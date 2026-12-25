import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RewardedAdsManager } from './ads';
import { GameAudio } from './audio';
import { ShadowDemon } from './demon';
import { KaiHero } from './hero';
import { InputController } from './input';
import {
  getOutfitById,
  getSwordById,
  getTrailById,
  getUpgradeCost,
  getUpgradeLevel,
  OUTFITS,
  SWORDS,
  TRAILS,
  UPGRADES,
} from './outfits';
import { warmupShaders } from './shaderWarmup';
import { bindAutoSave, DEFAULT_SAVE, loadPlayerSave, persistPlayerSave } from './storage';
import type { BambooPBRTextures } from './bambooScenery';
import type {
  GameHandle,
  GameScreen,
  GameStateSnapshot,
  GraphicsQuality,
  InputAction,
  LaneIndex,
  PowerupKind,
  SaveData,
  ShopTab,
  WorldBiome,
} from './types';
import { GameUI } from './ui';
import { BambooTempleWorld, createMorningSkyDome, getBiomeForDistance, LANE_WIDTH, LANE_X } from './world';

const FIXED_DT = 1 / 60;
const BASE_SPEED = 16.0;
const MAX_SPEED = 32.0;
const GRAVITY = -34.0;
const JUMP_VEL = 13.2;
const DOUBLE_JUMP_VEL = 12.2;
const FAST_DROP_VEL = -28.0;
const LANE_CHANGE_DURATION = 0.12;
const SLIDE_DURATION = 0.62;
const SLASH_DURATION = 0.28;
const POWERUP_MESSAGE_DURATION = 1.5;
const STUMBLE_RECOVERY_TIME = 6.0;
const DEMON_SURGE_DURATION = 2.0;

export class ShadowRunGame {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private skyDome: THREE.Mesh;
  private fog: THREE.FogExp2;

  private audio = new GameAudio();
  private ads = new RewardedAdsManager();
  private input: InputController;
  private ui: GameUI;

  private hero!: KaiHero;
  private demon!: ShadowDemon;
  private world!: BambooTempleWorld;

  private save: SaveData = {
    ...DEFAULT_SAVE,
    unlockedOutfits: [...DEFAULT_SAVE.unlockedOutfits],
    unlockedSwords: [...DEFAULT_SAVE.unlockedSwords],
    unlockedTrails: [...DEFAULT_SAVE.unlockedTrails],
    upgrades: { ...DEFAULT_SAVE.upgrades },
  };
  private screen: GameScreen = 'title';
  private shopOpen = false;
  private shopPreviewExpanded = false;
  private outfitThumbnails: Record<string, string> | null = null;
  private adOpen = false;
  private continueUsedThisRun = false;
  private doubleCoinsUsedThisRun = false;
  private runCoinsBanked = false;
  private shopTrailTimer = 0;
  private runCount = 0;

  // Simulation state
  private lane: LaneIndex = 0;
  private laneFromX = 0;
  private laneTargetX = 0;
  private laneMoveElapsed = 0;
  private laneMoveDuration = 0;
  private playerX = 0;
  private playerY = 0;
  private playerZ = 0;
  private velY = 0;
  private jumpCount = 0;
  private slideTimer = 0;
  private pendingAirSlide = false;
  private slashTimer = 0;
  private stumbleTimer = 0;
  private demonSurgeTimer = 0; // Exact 2-second close-up + red edge glow after stumble
  private invulnTimer = 0;
  private footstepDustTimer = 0;
  private frostBreathTimer = 0;

  // Traversal states
  private ziplineActive = false;
  private ziplineGrabT = 0;
  private ziplineGrabStartY = 0;
  private ziplineGrabStartX = 0;
  private ziplineSparkTimer = 0;
  private ziplineCamBlend = 0;
  private wallRunSide: -1 | 0 | 1 = 0;

  // Biome & power-ups
  private biome: WorldBiome = 'bamboo';
  private biomeBannerTimer = 0;
  private skyElapsed = 0;
  private tmpColor = new THREE.Color();
  private dragonDashTimer = 0;
  private coinMagnetTimer = 0;
  private shadowDecoyCharges = 0;
  private powerupMessageText: string | null = null;
  private powerupMessageTimer = 0;

  private speed = BASE_SPEED;
  private distance = 0;
  private score = 0;
  private lanternFlame = 0.85;
  private runCoins = 0;
  private shakeTimer = 0;
  private shakeIntensity = 0;
  private fallingInPit = false;

  // Camera state
  private introTime = 0;
  private camPos = new THREE.Vector3(0, 4.5, 9);
  private camLook = new THREE.Vector3(0, 1.4, -8);

  private timer = new THREE.Timer();
  private accumulator = 0;
  private rafId = 0;
  private disposed = false;
  private unsubscribeAutoSave: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(0xd4dfd0, 0.0118);
    this.scene.fog = this.fog;

    // Lightweight procedural warm-sunlit sky environment map for subtle wet stone puddle reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0xcfd9c8);
    const envSun = new THREE.Mesh(
      new THREE.SphereGeometry(4, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xffe4ad }),
    );
    envSun.position.set(16, 10, -14);
    envScene.add(envSun);
    const envGround = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshBasicMaterial({ color: 0x263a2c }),
    );
    envGround.rotation.x = -Math.PI / 2;
    envGround.position.y = -6;
    envScene.add(envGround);
    this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    this.scene.environmentIntensity = 0.65;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(58, 1, 0.1, 260);
    this.skyDome = createMorningSkyDome();
    this.scene.add(this.skyDome);

    this.hemiLight = new THREE.HemisphereLight(0xffe9c8, 0x263d2d, 1.28);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffd296, 2.85);
    this.sunLight.position.set(24, 15.5, -16);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 76;
    const d = 18;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.radius = 2.8;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const rimLight = new THREE.DirectionalLight(0x7ac5b8, 0.65);
    rimLight.position.set(-12, 8, -16);
    this.scene.add(rimLight);

    this.input = new InputController(canvas);
    this.input.onFirstGesture(() => this.audio.unlockAndStartBgm());
    this.input.onPause(() => {
      if (this.screen === 'playing') this.pause();
      else if (this.screen === 'paused') this.resume();
    });

    this.ui = new GameUI({
      onPlay: () => {
        this.audio.unlockAndStartBgm();
        this.audio.playSfx('ui_click');
        this.startRun();
      },
      onPause: () => {
        this.audio.playSfx('ui_click');
        this.pause();
      },
      onResume: () => {
        this.audio.playSfx('ui_click');
        this.resume();
      },
      onRestart: () => {
        this.audio.unlockAndStartBgm();
        this.audio.playSfx('ui_click');
        this.startRun();
      },
      onHome: () => {
        this.audio.playSfx('ui_click');
        this.returnToTitle();
      },
      onToggleMute: () => {
        this.audio.unlockAndStartBgm();
        return this.audio.toggleMute();
      },
      onToggleGraphics: () => {
        this.audio.playSfx('ui_click');
        const next: GraphicsQuality = this.save.graphicsQuality === 'high' ? 'low' : 'high';
        this.applyGraphicsQuality(next, true);
        return next;
      },
      onShopOpen: (open) => {
        this.shopOpen = open;
        this.shopPreviewExpanded = false;
        this.input.reset();
        if (open) {
          this.ensureOutfitThumbnails();
          this.hero.resetPose();
          this.hero.group.position.set(0, 0, 0);
          this.demon.setMode('hidden');
        } else {
          // Restore currently equipped loadout when closing shop
          this.applyEquippedLoadout();
        }
      },
      onShopPreviewFocus: (expanded) => {
        this.shopPreviewExpanded = expanded;
      },
      onPreviewItem: (tab, id) => {
        this.audio.playSfx('ui_click');
        this.previewShopItem(tab, id);
      },
      onEquipItem: (tab, id) => {
        this.audio.playSfx('ui_click');
        this.equipShopItem(tab, id);
      },
      onBuyItem: (tab, id) => {
        this.buyShopItem(tab, id);
      },
      onAdContinue: () => {
        void this.handleAdContinue();
      },
      onAdDouble: () => {
        void this.handleAdDouble();
      },
    });

    this.handleResize();
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
  }

  async init(): Promise<void> {
    const gltfLoader = new GLTFLoader();
    const texLoader = new THREE.TextureLoader();

    const [
      saveData,
      kaiGltf,
      demonGltf,
      propsGltf,
      bambooPropsGltf,
      stoneTex,
      bambooTex,
      bStoneAlbedo,
      bStoneNormal,
      bStoneRough,
      bBarkAlbedo,
      bBarkNormal,
      bBarkRough,
      bGroundAlbedo,
      bGroundNormal,
      bGroundRough,
    ] = await Promise.all([
      loadPlayerSave(),
      gltfLoader.loadAsync('assets/models/kai.glb'),
      gltfLoader.loadAsync('assets/models/shadow_demon.glb'),
      gltfLoader.loadAsync('assets/models/temple_props.glb'),
      gltfLoader.loadAsync('assets/models/bamboo_temple_props.glb'),
      texLoader.loadAsync('assets/textures/stone_path.png'),
      texLoader.loadAsync('assets/textures/bamboo_bark.png'),
      texLoader.loadAsync('assets/textures/bamboo_stone_albedo.png'),
      texLoader.loadAsync('assets/textures/bamboo_stone_normal.data.png'),
      texLoader.loadAsync('assets/textures/bamboo_stone_roughness.data.png'),
      texLoader.loadAsync('assets/textures/bamboo_bark_hd.png'),
      texLoader.loadAsync('assets/textures/bamboo_bark_normal.data.png'),
      texLoader.loadAsync('assets/textures/bamboo_bark_roughness.data.png'),
      texLoader.loadAsync('assets/textures/bamboo_ground_albedo.png'),
      texLoader.loadAsync('assets/textures/bamboo_ground_normal.data.png'),
      texLoader.loadAsync('assets/textures/bamboo_ground_roughness.data.png'),
      this.audio.preload(),
            this.ads.init(),
    ]);

    this.save = saveData;
    this.ui.updateMuteLabel(this.audio.isMuted());

    const bambooPbr: BambooPBRTextures = {
      stoneAlbedo: bStoneAlbedo,
      stoneNormal: bStoneNormal,
      stoneRoughness: bStoneRough,
      barkAlbedo: bBarkAlbedo,
      barkNormal: bBarkNormal,
      barkRoughness: bBarkRough,
      groundAlbedo: bGroundAlbedo,
      groundNormal: bGroundNormal,
      groundRoughness: bGroundRough,
    };

    this.world = new BambooTempleWorld(propsGltf.scene, bambooPropsGltf.scene, stoneTex, bambooTex, bambooPbr);
    this.scene.add(this.world.group);

    this.hero = new KaiHero(kaiGltf.scene);
    this.applyEquippedLoadout();
    this.scene.add(this.hero.group);

    this.demon = new ShadowDemon(demonGltf.scene);
    this.demon.setMode('hidden');
    this.scene.add(this.demon.group);

    this.applyGraphicsQuality(this.save.graphicsQuality, false);

    this.camera.position.set(0, 3.6, 8.2);
    this.camera.lookAt(0, 1.3, -4);

    await warmupShaders({
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      deferredObjects: this.world.getDeferredObjects(),
      textures: [
        stoneTex,
        bambooTex,
        bStoneAlbedo,
        bStoneNormal,
        bStoneRough,
        bBarkAlbedo,
        bBarkNormal,
        bBarkRough,
        bGroundAlbedo,
        bGroundNormal,
        bGroundRough,
      ],
    });

    this.unsubscribeAutoSave = bindAutoSave(() => this.save);
    this.ui.renderShop(this.save);
    this.ui.setScreen('title', this.save);
    this.ui.setReady();

    this.registerDebugHandle();
    this.timer.reset();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private applyGraphicsQuality(quality: GraphicsQuality, persist: boolean): void {
    this.save.graphicsQuality = quality;
    const isHigh = quality === 'high';
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(Math.min(dpr, isHigh ? 1.75 : 1.15));
    this.sunLight.castShadow = isHigh;
    this.scene.environmentIntensity = isHigh ? 0.65 : 0.25;
    if (this.world) {
      this.world.setGraphicsQuality(quality);
    }
    this.ui.updateGraphicsLabel(quality);
    if (persist) {
      void persistPlayerSave(this.save);
    }
  }

  private applyEquippedLoadout(): void {
    this.hero.applyOutfit(getOutfitById(this.save.selectedOutfit));
    this.hero.applySword(getSwordById(this.save.selectedSword));
    this.hero.applyTrail(getTrailById(this.save.selectedTrail));
  }

  private ensureOutfitThumbnails(): void {
    if (this.outfitThumbnails) {
      this.ui.setOutfitThumbnails(this.outfitThumbnails);
      return;
    }

    const size = 128;
    const rt = new THREE.WebGLRenderTarget(size, size, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
    });
    const thumbScene = new THREE.Scene();
    thumbScene.background = new THREE.Color(0x162338);
    thumbScene.add(new THREE.HemisphereLight(0xeef7ff, 0x26384d, 1.55));
    const keyLight = new THREE.DirectionalLight(0xfff0d4, 2.35);
    keyLight.position.set(2.4, 3.6, 3.2);
    thumbScene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x66d9eb, 0.95);
    rimLight.position.set(-2.6, 2.1, -2.0);
    thumbScene.add(rimLight);

    const thumbCam = new THREE.PerspectiveCamera(36, 1, 0.1, 20);
    thumbCam.position.set(0, 1.32, 2.35);
    thumbCam.lookAt(0, 1.06, 0);

    const prevParent = this.hero.group.parent;
    const prevPos = this.hero.group.position.clone();
    const prevTarget = this.renderer.getRenderTarget();

    thumbScene.add(this.hero.group);
    this.hero.group.position.set(0, 0, 0);
    this.hero.resetPose();
    this.hero.setState('idle');
    this.hero.update(0.016, 0, 0, 0, 0, false);
    this.hero.setPreviewYaw(0.38);

    const pixels = new Uint8Array(size * size * 4);
    const canvas2d = document.createElement('canvas');
    canvas2d.width = size;
    canvas2d.height = size;
    const ctx = canvas2d.getContext('2d');
    const imgData = ctx ? ctx.createImageData(size, size) : null;

    // Precompute linear -> sRGB LUT for vivid, accurate thumbnail colors
    const srgbLut = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      srgbLut[i] = Math.min(255, Math.round(Math.pow(i / 255, 1 / 2.2) * 255));
    }

    const thumbs: Record<string, string> = {};
    try {
      this.renderer.setRenderTarget(rt);
      for (const outfit of OUTFITS) {
        this.hero.applyOutfit(outfit);
        this.renderer.clear();
        this.renderer.render(thumbScene, thumbCam);
        this.renderer.readRenderTargetPixels(rt, 0, 0, size, size, pixels);

        if (ctx && imgData) {
          const dst = imgData.data;
          for (let y = 0; y < size; y++) {
            const srcRow = (size - 1 - y) * size * 4;
            const dstRow = y * size * 4;
            for (let x = 0; x < size * 4; x += 4) {
              dst[dstRow + x] = srgbLut[pixels[srcRow + x]];
              dst[dstRow + x + 1] = srgbLut[pixels[srcRow + x + 1]];
              dst[dstRow + x + 2] = srgbLut[pixels[srcRow + x + 2]];
              dst[dstRow + x + 3] = 255;
            }
          }
          ctx.putImageData(imgData, 0, 0);
          thumbs[outfit.id] = canvas2d.toDataURL('image/png');
        }
      }
    } finally {
      this.renderer.setRenderTarget(prevTarget);
      if (prevParent) prevParent.add(this.hero.group);
      this.hero.group.position.copy(prevPos);
      this.applyEquippedLoadout();
      rt.dispose();
    }

    this.outfitThumbnails = thumbs;
    this.ui.setOutfitThumbnails(thumbs);
  }

  private previewShopItem(tab: ShopTab, id: string): void {
    if (tab === 'outfits') {
      this.hero.applyOutfit(getOutfitById(id));
    } else if (tab === 'swords') {
      this.hero.applySword(getSwordById(id));
      this.hero.triggerSlash();
    } else if (tab === 'trails') {
      const tr = getTrailById(id);
      this.hero.applyTrail(tr);
      this.world.spawnBurst(0, 0.85, 0, 14, tr.color, 3.2, 2.8);
    }
  }

  private equipShopItem(tab: ShopTab, id: string): void {
    if (tab === 'outfits' && this.save.unlockedOutfits.includes(id)) {
      this.save.selectedOutfit = id;
    } else if (tab === 'swords' && this.save.unlockedSwords.includes(id)) {
      this.save.selectedSword = id;
    } else if (tab === 'trails' && this.save.unlockedTrails.includes(id)) {
      this.save.selectedTrail = id;
    }
    this.applyEquippedLoadout();
    this.ui.renderShop(this.save);
    void persistPlayerSave(this.save);
  }

  private buyShopItem(tab: ShopTab, id: string): void {
    this.audio.unlockAndStartBgm();
    if (tab === 'outfits') {
      const item = OUTFITS.find((o) => o.id === id);
      if (!item || this.save.unlockedOutfits.includes(id) || this.save.totalCoins < item.cost) return;
      this.save.totalCoins -= item.cost;
      this.save.unlockedOutfits.push(id);
      this.save.selectedOutfit = id;
    } else if (tab === 'swords') {
      const item = SWORDS.find((s) => s.id === id);
      if (!item || this.save.unlockedSwords.includes(id) || this.save.totalCoins < item.cost) return;
      this.save.totalCoins -= item.cost;
      this.save.unlockedSwords.push(id);
      this.save.selectedSword = id;
    } else if (tab === 'trails') {
      const item = TRAILS.find((t) => t.id === id);
      if (!item || this.save.unlockedTrails.includes(id) || this.save.totalCoins < item.cost) return;
      this.save.totalCoins -= item.cost;
      this.save.unlockedTrails.push(id);
      this.save.selectedTrail = id;
    } else if (tab === 'upgrades') {
      const up = UPGRADES.find((u) => u.id === id);
      if (!up) return;
      const lv = getUpgradeLevel(this.save.upgrades, up.id);
      const cost = getUpgradeCost(up, lv);
      if (lv >= up.maxLevel || this.save.totalCoins < cost) return;
      this.save.totalCoins -= cost;
      this.save.upgrades[up.id] = lv + 1;
    }
    this.audio.playSfx('coin', { rate: 1.18 });
    this.applyEquippedLoadout();
    this.ui.renderShop(this.save);
    void persistPlayerSave(this.save);
  }

  private registerDebugHandle(): void {
    const self = this;
    const handle: GameHandle = {
      get state(): GameStateSnapshot {
        return self.buildSnapshot();
      },
      sim(seconds: number): void {
        const steps = Math.max(1, Math.round(seconds / FIXED_DT));
        for (let i = 0; i < steps; i++) {
          self.stepSimulation(FIXED_DT);
        }
        self.updateCamera(FIXED_DT);
        self.world.setOcclusionContext(self.camera.position, self.hero.group.position, self.screen === 'playing');
        self.demon.update(FIXED_DT, self.camera, self.playerX, self.speed);
        self.renderer.render(self.scene, self.camera);
      },
      pause: () => self.pause(),
      resume: () => self.resume(),
      startRun: () => self.startRun(),
      triggerAction: (action: InputAction) => {
        if (self.screen === 'playing') self.input.enqueue(action);
      },
      addCoins: (amount: number) => {
        self.save.totalCoins += amount;
        self.ui.renderShop(self.save);
        void persistPlayerSave(self.save);
      },
      triggerStumble: () => {
        if (self.screen === 'playing') {
          self.handleObstacleHit(self.playerX, self.playerZ);
        }
      },
      setDistance: (meters: number) => {
        self.playerZ = -Math.max(0, meters);
        self.distance = Math.floor(-self.playerZ);
        self.world.warpToDistance(self.distance);
        self.updateBiomeState(5.0);
        self.world.update(FIXED_DT, self.playerZ, self.speed, self.screen === 'playing');
        self.hero.group.position.set(self.playerX, self.playerY, self.playerZ);
        self.updateCamera(1.0);
        self.renderer.render(self.scene, self.camera);
      },
      triggerZipline: () => {
        if (self.screen === 'playing') {
          self.world.spawnZiplineAhead(self.playerZ);
        }
      },
      setGraphicsQuality: (quality: GraphicsQuality) => {
        self.applyGraphicsQuality(quality, true);
        self.renderer.render(self.scene, self.camera);
      },
    };
    window.game = handle;
  }

  private buildSnapshot(): GameStateSnapshot {
    return {
      screen: this.screen,
      score: Math.floor(this.score),
      distance: this.distance,
      coins: this.runCoins,
      totalCoins: this.save.totalCoins,
      bestDistance: this.save.bestDistance,
      lives: this.screen === 'gameover' ? 0 : this.stumbleTimer > 0 ? 1 : 2,
      stumbled: this.stumbleTimer > 0,
      demonSurgeActive: this.demonSurgeTimer > 0,
      speed: Number(this.speed.toFixed(2)),
      biome: this.biome,
      graphicsQuality: this.save.graphicsQuality,
      selectedOutfit: this.save.selectedOutfit,
      selectedSword: this.save.selectedSword,
      selectedTrail: this.save.selectedTrail,
      traversal: this.ziplineActive ? 'zipline' : this.wallRunSide !== 0 ? 'wallrun' : 'normal',
      pendingTurn: null,
      player: {
        lane: this.lane,
        x: Number(this.playerX.toFixed(2)),
        y: Number(this.playerY.toFixed(2)),
        z: Number(this.playerZ.toFixed(2)),
        isJumping: this.jumpCount > 0,
        jumpCount: this.jumpCount,
        isSliding: this.slideTimer > 0,
        isSlashing: this.slashTimer > 0,
      },
    };
  }

  private getScoreMultiplier(): number {
    if (this.lanternFlame >= 0.72) return 3;
    if (this.lanternFlame >= 0.40) return 2;
    return 1;
  }

  private focusGameCanvas(): void {
    (document.activeElement as HTMLElement | null)?.blur?.();
    window.focus?.();
    this.canvas.focus?.({ preventScroll: true });
  }

  startRun(): void {
    this.shopOpen = false;
    this.shopPreviewExpanded = false;
    this.adOpen = false;
    this.focusGameCanvas();
    this.screen = 'playing';
    this.lane = 0;
    this.laneFromX = 0;
    this.laneTargetX = 0;
    this.laneMoveElapsed = 0;
    this.laneMoveDuration = 0;
    this.playerX = 0;
    this.playerY = 0;
    this.playerZ = 0;
    this.velY = 0;
    this.jumpCount = 0;
    this.slideTimer = 0;
    this.pendingAirSlide = false;
    this.slashTimer = 0;
    this.stumbleTimer = 0;
    this.demonSurgeTimer = 0;
    this.invulnTimer = 0;
    this.ziplineActive = false;
    this.ziplineGrabT = 0;
    this.ziplineSparkTimer = 0;
    this.ziplineCamBlend = 0;
    this.wallRunSide = 0;
    this.biome = 'bamboo';
    this.biomeBannerTimer = 0;
    this.dragonDashTimer = 0;
    this.coinMagnetTimer = 0;
    this.shadowDecoyCharges = getUpgradeLevel(this.save.upgrades, 'shadow_decoy') > 0 ? 1 : 0;
    this.powerupMessageText = null;
    this.powerupMessageTimer = 0;

    this.speed = BASE_SPEED;
    this.distance = 0;
    this.score = 0;
    this.lanternFlame = 0.85;
    this.runCoins = 0;
    this.continueUsedThisRun = false;
    this.doubleCoinsUsedThisRun = false;
    this.runCoinsBanked = false;
    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this.fallingInPit = false;
    this.accumulator = 0;
    this.timer.reset();

    this.world.reset();
    this.audio.updateDynamicWind(0, 'bamboo', false, false);
    this.audio.setWorldMood('bamboo');
    this.applyEquippedLoadout();
    this.hero.resetPose();
    this.hero.setLanternBrightness(this.lanternFlame);
    this.hero.group.position.set(0, 0, 0);
    this.hero.setState('run');

    this.demon.reset();
    this.demon.setFlameLevel(this.lanternFlame);
    this.demon.setMode('far');

    this.input.setEnabled(true);
    this.ui.setScreen('playing', this.save, this.biome);
    this.ui.showSwipeTutorialIfFirstRun();
    this.ui.updateHud(0, 0, 0, this.speed, null, 'default', null, this.lanternFlame, this.getScoreMultiplier());
  }

  pause(): void {
    if (this.screen !== 'playing') return;
    this.screen = 'paused';
    this.audio.updateDynamicWind(0, this.biome, false, false);
    this.input.setEnabled(false);
    this.ui.setScreen('paused', this.save, this.biome);
  }

  resume(): void {
    if (this.screen !== 'paused') return;
    this.shopOpen = false;
    this.shopPreviewExpanded = false;
    this.adOpen = false;
    this.focusGameCanvas();
    this.screen = 'playing';
    this.accumulator = 0;
    this.input.setEnabled(true);
    this.timer.reset();
    this.ui.setScreen('playing', this.save, this.biome);
  }

  returnToTitle(): void {
    this.shopOpen = false;
    this.screen = 'title';
    this.biome = 'bamboo';
    this.ziplineActive = false;
    this.ziplineCamBlend = 0;
    this.audio.updateDynamicWind(0, 'bamboo', false, false);
    this.input.setEnabled(false);
    this.world.reset();
    this.audio.setWorldMood('bamboo');
    this.applyEquippedLoadout();
    this.hero.resetPose();
    this.hero.group.position.set(0, 0, 0);
    this.demon.setMode('hidden');
    this.introTime = 0;
    this.ui.setScreen('title', this.save, this.biome);
  }

  private loop = (time: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    this.timer.update(time);
    if (this.adOpen) return;
    const rawDt = Math.min(this.timer.getDelta(), 0.05);

    this.input.pollGamepad();

    if (this.shopOpen) {
      this.hero.setState('idle');
      this.hero.update(rawDt, 14, 0, 0, 0, true);
      this.world.update(rawDt, 0, 0, false);
      this.shopTrailTimer -= rawDt;
      if (this.shopTrailTimer <= 0) {
        this.shopTrailTimer = 0.28;
        const [c1] = this.hero.getTrailColors();
        this.world.spawnBurst(0, 0.25, 0.25, 2, c1, 1.4, 1.2);
      }
    } else if (this.screen === 'playing') {
      this.accumulator += rawDt;
      while (this.accumulator >= FIXED_DT) {
        this.stepSimulation(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }
      this.updateHudState();
    } else if (this.screen === 'title') {
      this.introTime += rawDt;
      this.hero.update(rawDt, 0, 0, 0);
      this.world.update(rawDt, 0, 0, false);
    } else if (this.screen === 'gameover') {
      this.hero.update(rawDt, 0, 0, this.fallingInPit ? -10 : 0);
      this.world.update(rawDt, this.playerZ, 0, false);
    }

    this.updateCamera(rawDt);
    this.world.setOcclusionContext(
      this.camera.position,
      this.hero.group.position,
      this.screen === 'playing' && !this.shopOpen,
    );
    if (!this.shopOpen && (this.screen === 'playing' || this.screen === 'gameover')) {
      this.demon.update(rawDt, this.camera, this.playerX, this.screen === 'playing' ? this.speed : 0);
    }

    this.skyDome.position.copy(this.camera.position);
    if (this.biome === 'bamboo') {
      this.sunLight.position.set(this.playerX + 24, 15.5, this.playerZ - 16);
    } else {
      this.sunLight.position.set(this.playerX + 14, 24, this.playerZ + 10);
    }
    this.sunLight.target.position.set(this.playerX, 0, this.playerZ - 10);
    this.sunLight.target.updateMatrixWorld();

    this.renderer.render(this.scene, this.camera);
  };

  private showPowerupMessage(text: string): void {
    this.powerupMessageText = text;
    this.powerupMessageTimer = POWERUP_MESSAGE_DURATION;
  }

  private startLaneChange(nextLane: LaneIndex): void {
    this.lane = nextLane;
    const newTargetX = LANE_X[nextLane];
    const dist = Math.abs(newTargetX - this.playerX);
    this.laneFromX = this.playerX;
    this.laneTargetX = newTargetX;
    this.laneMoveElapsed = 0;
    this.laneMoveDuration =
      dist > 0.01 ? Math.max(0.03, LANE_CHANGE_DURATION * Math.min(1, dist / LANE_WIDTH)) : 0;
  }

  private updateHudState(): void {
    let banner: string | null = null;
    let bannerTheme: 'default' | WorldBiome = 'default';

    if (this.biomeBannerTimer > 0) {
      const worldLabels: Record<WorldBiome, string> = {
        bamboo: 'BAMBOO TEMPLE',
        frozen: 'FROZEN FORTRESS',
        lava: 'LAVA CAVES',
        moonlit: 'MOONLIT VILLAGE',
      };
      banner = worldLabels[this.biome];
      bannerTheme = this.biome;
    } else if (this.world.ziplineSection.active && !this.ziplineActive) {
      const dist = this.playerZ - this.world.ziplineSection.zStart;
      if (dist > 0 && dist < 24) {
        banner = 'ZIPLINE GORGE AHEAD';
      }
    } else if (this.ziplineActive) {
      banner = 'ZIPLINE';
    } else if (this.wallRunSide !== 0) {
      banner = 'WALL-RUN!';
    }

    const powerupText = this.powerupMessageTimer > 0 ? this.powerupMessageText : null;

    this.ui.updateHud(
      this.distance,
      this.runCoins,
      this.demonSurgeTimer,
      this.speed,
      banner,
      bannerTheme,
      powerupText,
      this.lanternFlame,
      this.getScoreMultiplier(),
    );
  }

  private updateBiomeState(dt: number): void {
    this.skyElapsed += dt;
    const newBiome: WorldBiome = getBiomeForDistance(this.distance);
    if (newBiome !== this.biome) {
      this.biome = newBiome;
      this.world.setBiome(newBiome);
      this.audio.setWorldMood(newBiome);
      this.biomeBannerTimer = 3.2;
      const burstColors: Record<WorldBiome, number> = {
        bamboo: 0x2ed593,
        frozen: 0x7ae8ff,
        lava: 0xff6b2b,
        moonlit: 0x9cb4ff,
      };
      this.world.spawnBurst(this.playerX, 2.0, this.playerZ - 2, 22, burstColors[newBiome], 7.0, 5.0);
      this.audio.playSfx('shatter', { rate: 1.25 });
    }

    const rate = Math.min(1, dt * 1.8);
    // Warm golden-hour low sunlight & layered mist for Bamboo Temple
    let fogHex = 0xd4dfd0;
    let fogDensity = 0.0118;
    let zenithHex = 0x294c66;
    let horizonHex = 0xebd9b8;
    let sunGlowHex = 0xffc16e;
    let groundHex = 0x1e3326;
    let nightTarget = 0.0;
    let hemiSkyHex = 0xffe9c8;
    let hemiGroundHex = 0x263d2d;
    let hemiIntensity = 1.28;
    let sunHex = 0xffd296;
    let sunIntensity = 2.85;

    if (this.biome === 'frozen') {
      fogHex = 0xc2dcf0;
      fogDensity = 0.013;
      zenithHex = 0x19335c;
      horizonHex = 0xcfe6f7;
      sunGlowHex = 0xd8f3ff;
      groundHex = 0x456278;
      hemiSkyHex = 0xdcf0ff;
      hemiGroundHex = 0x4d6c85;
      hemiIntensity = 1.48;
      sunHex = 0xddeeff;
      sunIntensity = 2.45;
    } else if (this.biome === 'lava') {
      fogHex = 0x4a1a12;
      fogDensity = 0.0145;
      zenithHex = 0x1d090b;
      horizonHex = 0x872b14;
      sunGlowHex = 0xff7b29;
      groundHex = 0x2b0b08;
      hemiSkyHex = 0xff9a66;
      hemiGroundHex = 0x5c2012;
      hemiIntensity = 1.35;
      sunHex = 0xffb16b;
      sunIntensity = 2.4;
    } else if (this.biome === 'moonlit') {
      fogHex = 0x16223d;
      fogDensity = 0.012;
      zenithHex = 0x070d1f;
      horizonHex = 0x1d2e54;
      sunGlowHex = 0xb8d0ff;
      groundHex = 0x0c1324;
      nightTarget = 1.0;
      hemiSkyHex = 0x7c9ad4;
      hemiGroundHex = 0x2a3652;
      hemiIntensity = 1.32;
      sunHex = 0xc8deff;
      sunIntensity = 2.15;
    }

    this.fog.color.lerp(this.tmpColor.setHex(fogHex), rate);
    this.fog.density = THREE.MathUtils.lerp(this.fog.density, fogDensity, rate);

    const skyMat = this.skyDome.material as THREE.ShaderMaterial;
    (skyMat.uniforms.uZenith.value as THREE.Color).lerp(this.tmpColor.setHex(zenithHex), rate);
    (skyMat.uniforms.uHorizon.value as THREE.Color).lerp(this.tmpColor.setHex(horizonHex), rate);
    (skyMat.uniforms.uWarmSun.value as THREE.Color).lerp(this.tmpColor.setHex(sunGlowHex), rate);
    (skyMat.uniforms.uGround.value as THREE.Color).lerp(this.tmpColor.setHex(groundHex), rate);
    skyMat.uniforms.uNightAmount.value = THREE.MathUtils.lerp(skyMat.uniforms.uNightAmount.value as number, nightTarget, rate);
    skyMat.uniforms.uTime.value = this.skyElapsed;

    this.hemiLight.color.lerp(this.tmpColor.setHex(hemiSkyHex), rate);
    this.hemiLight.groundColor.lerp(this.tmpColor.setHex(hemiGroundHex), rate);
    this.hemiLight.intensity = THREE.MathUtils.lerp(this.hemiLight.intensity, hemiIntensity, rate);
    this.sunLight.color.lerp(this.tmpColor.setHex(sunHex), rate);
    this.sunLight.intensity = THREE.MathUtils.lerp(this.sunLight.intensity, sunIntensity, rate);
  }

  private stepSimulation(dt: number): void {
    if (this.screen !== 'playing') return;

    // 1. Speed ramps smoothly with distance (plus boost on Dragon Dash or Zipline)
    const baseTarget = Math.min(MAX_SPEED, BASE_SPEED + this.distance * 0.016);
    const boost = this.dragonDashTimer > 0 ? 7.5 : this.ziplineActive ? 5.0 : 0;
    this.speed = THREE.MathUtils.lerp(this.speed, baseTarget + boost, dt * 2.0);

    // 2. Process buffered inputs (with 90-degree Turn Junction intercept!)
    this.processBufferedInputs();

    // 3. Timers & Lantern Meter (dims slowly while running; never ends the run on low flame)
    if (this.slideTimer > 0) this.slideTimer = Math.max(0, this.slideTimer - dt);
    if (this.slashTimer > 0) this.slashTimer = Math.max(0, this.slashTimer - dt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.biomeBannerTimer > 0) this.biomeBannerTimer = Math.max(0, this.biomeBannerTimer - dt);
    if (this.dragonDashTimer > 0) this.dragonDashTimer = Math.max(0, this.dragonDashTimer - dt);
    if (this.coinMagnetTimer > 0) this.coinMagnetTimer = Math.max(0, this.coinMagnetTimer - dt);
    if (this.powerupMessageTimer > 0) {
      this.powerupMessageTimer = Math.max(0, this.powerupMessageTimer - dt);
      if (this.powerupMessageTimer === 0) {
        this.powerupMessageText = null;
      }
    }

    this.lanternFlame = Math.max(0.08, this.lanternFlame - dt * 0.042);
    this.hero.setLanternBrightness(this.lanternFlame);
    this.demon.setFlameLevel(this.lanternFlame);

    // 2-second demon surge + red edge glow timer (returns demon to normal bottom edge after 2s)
    if (this.demonSurgeTimer > 0) {
      this.demonSurgeTimer = Math.max(0, this.demonSurgeTimer - dt);
      if (this.demonSurgeTimer === 0) {
        this.demon.setMode('far');
      }
    }

    if (this.stumbleTimer > 0) {
      this.stumbleTimer = Math.max(0, this.stumbleTimer - dt);
    }

    // 4. Advance Kai forward (-Z) and laterally toward target lane (~0.12s reversible transition)
    const stepDist = this.speed * dt;
    this.playerZ -= stepDist;
    this.distance = Math.floor(-this.playerZ);
    this.score += stepDist * this.getScoreMultiplier();
    this.updateBiomeState(dt);

    const prevX = this.playerX;
    if (!this.ziplineActive) {
      if (this.laneMoveDuration > 0) {
        this.laneMoveElapsed += dt;
        const t = Math.min(1, this.laneMoveElapsed / this.laneMoveDuration);
        const ease = 1 - (1 - t) * (1 - t);
        this.playerX = THREE.MathUtils.lerp(this.laneFromX, this.laneTargetX, ease);
        if (t >= 1) {
          this.playerX = this.laneTargetX;
          this.laneMoveDuration = 0;
        }
      } else {
        this.playerX = LANE_X[this.lane];
      }
    }
    const laneBank = THREE.MathUtils.clamp((this.playerX - prevX) / Math.max(dt * 14, 0.001), -1.5, 1.5);

    // 5. Check Zipline & Wall-Run traversal states
    this.updateTraversalStates(dt);

    // 6. Vertical physics & bridge gap check (skipped while on Zipline or Wall-Run)
    const overGap = this.world.isOverGap(this.playerZ);
    if (!this.fallingInPit && !this.ziplineActive && this.wallRunSide === 0) {
      if (this.playerY > 0 || this.velY > 0 || overGap) {
        this.velY += GRAVITY * dt;
        this.playerY += this.velY * dt;

        if (!overGap && this.playerY <= 0) {
          this.playerY = 0;
          this.velY = 0;
          if (this.jumpCount > 0) {
            const [c1] = this.hero.getTrailColors();
            this.world.spawnBurst(this.playerX, 0.1, this.playerZ, 8, c1, 3.2, 2.2);
          }
          this.jumpCount = 0;
          if (this.pendingAirSlide) {
            this.pendingAirSlide = false;
            this.slideTimer = SLIDE_DURATION;
            this.audio.playSfx('slide', { jitter: 0.06 });
          }
        } else if (overGap && this.playerY < -0.55) {
          if (this.dragonDashTimer > 0) {
            this.playerY = 0.25;
            this.velY = 0;
          } else {
            this.fallingInPit = true;
            this.triggerGameOver('You plunged into the chasm!');
            return;
          }
        }
      }
    }

    // 7. Footstep trail / slide sparks / wall-run sparks + Frost breath in Frozen Fortress
    if ((this.playerY <= 0.02 && !overGap) || this.wallRunSide !== 0) {
      this.footstepDustTimer -= dt;
      if (this.footstepDustTimer <= 0) {
        const isSlide = this.slideTimer > 0;
        const [c1, c2] = this.hero.getTrailColors();
        this.footstepDustTimer = isSlide ? 0.04 : this.wallRunSide !== 0 ? 0.06 : 0.13;
        this.world.spawnBurst(
          this.playerX + (this.wallRunSide !== 0 ? this.wallRunSide * 0.5 : 0),
          this.wallRunSide !== 0 ? this.playerY + 0.3 : 0.08,
          this.playerZ + 0.35,
          isSlide ? 4 : 2,
          isSlide ? c2 : c1,
          isSlide ? 3.2 : 1.4,
          isSlide ? 2.4 : 1.1,
        );
      }
    }

    if (this.biome === 'frozen') {
      this.frostBreathTimer -= dt;
      if (this.frostBreathTimer <= 0) {
        this.frostBreathTimer = 0.36;
        const headY = this.playerY + (this.slideTimer > 0 ? 0.72 : 1.48);
        this.world.spawnFrostBreath(this.playerX, headY, this.playerZ - 0.15);
      }
    }

    // Dynamic wind sound scaling with speed, Frozen Mountain Fortress, and zipline rides
    this.audio.updateDynamicWind(this.speed, this.biome, this.ziplineActive, true);

    // 8. Update Hero pose & position
    this.hero.group.position.set(this.playerX, this.playerY, this.playerZ);
    if (this.ziplineActive) {
      this.hero.setState('zipline');
    } else if (this.wallRunSide !== 0) {
      this.hero.setState('wallrun');
    } else if (this.invulnTimer > 0.35) {
      this.hero.setState('stumble');
    } else if (this.jumpCount >= 2 && this.playerY > 0.1) {
      this.hero.setState('double_jump');
    } else if (this.playerY > 0.1) {
      this.hero.setState('jump');
    } else if (this.slideTimer > 0) {
      this.hero.setState('slide');
    } else {
      this.hero.setState('run');
    }
    this.hero.update(dt, this.speed, laneBank, overGap ? -10 : 0, this.wallRunSide);

    // 9. Update World
    this.world.update(dt, this.playerZ, this.speed, true);

    // 10. Collisions (Coins + Power-ups + Obstacles + Slash shattering)
    this.checkCoins(dt);
    this.checkPowerups();
    this.checkObstacles();
  }

  private updateTraversalStates(dt: number): void {
    // Zipline over Deep Misty Gorge
    const zip = this.world.ziplineSection;
    if (zip.active) {
      if (!this.ziplineActive) {
        // Grab zipline smoothly from launch ramp or early jump near entry bamboo tower
        const onRamp = this.playerZ <= zip.zStart + 1.8 && this.playerZ >= zip.zStart - 3.5;
        const jumpedEarly = this.playerZ <= zip.zStart + 4.2 && this.playerZ >= zip.zStart - 3.5 && (this.playerY > 0.35 || this.velY > 0);
        if (onRamp || jumpedEarly) {
          this.ziplineActive = true;
          this.ziplineGrabT = 0;
          this.ziplineGrabStartY = this.playerY;
          this.ziplineGrabStartX = this.playerX;
          this.ziplineSparkTimer = 0;
          this.lane = 0;
          this.laneFromX = 0;
          this.laneTargetX = 0;
          this.laneMoveElapsed = 0;
          this.laneMoveDuration = 0;
          this.velY = 0;
          this.jumpCount = 0;
          this.slideTimer = 0;
          this.pendingAirSlide = false;
          this.wallRunSide = 0;
          this.audio.playSfx('double_jump', { rate: 1.15 });
          const ropeY = this.world.getZiplineRopeY(this.playerZ);
          this.world.spawnBurst(0, ropeY - 0.1, this.playerZ, 10, 0xffe082, 3.6, 1.8);
        }
      } else {
        // Smooth grab ease-in up to hanging beneath the pulley handle
        this.ziplineGrabT = Math.min(1, this.ziplineGrabT + dt * 4.6);
        const ease = this.ziplineGrabT * this.ziplineGrabT * (3 - 2 * this.ziplineGrabT);
        const ropeY = this.world.getZiplineRopeY(this.playerZ);
        const targetHangY = ropeY - 2.18;
        this.playerY = THREE.MathUtils.lerp(this.ziplineGrabStartY, targetHangY, ease);
        this.playerX = THREE.MathUtils.lerp(this.ziplineGrabStartX, 0, ease);
        this.velY = 0;

        this.world.updateZiplineHandle(this.playerZ, true);

        // Small friction sparks off the pulley wheel along the braided rope
        this.ziplineSparkTimer -= dt;
        if (this.ziplineSparkTimer <= 0) {
          this.ziplineSparkTimer = 0.055;
          this.world.spawnBurst(0, ropeY - 0.05, this.playerZ + 0.15, 2, 0xffd66b, 2.2, 1.2);
        }

        if (this.playerZ <= zip.zEnd + 1.2) {
          // Smooth athletic dismount arc onto the far platform
          this.ziplineActive = false;
          this.world.updateZiplineHandle(zip.zEnd, false);
          this.velY = -3.8;
          this.jumpCount = 1;
          this.audio.playSfx('jump', { rate: 0.92 });
          this.world.spawnBurst(0, ropeY - 0.1, this.playerZ, 8, 0xffe082, 3.4, 1.8);
        }
      }
    } else if (this.ziplineActive) {
      this.ziplineActive = false;
    }

    // Short Wall-Run
    const wr = this.world.wallRunSection;
    if (wr.active && !this.ziplineActive) {
      const inRange = this.playerZ <= wr.zStart + 0.5 && this.playerZ >= wr.zEnd - 0.5;
      if (inRange && this.lane === wr.side) {
        if (this.wallRunSide === 0) {
          this.audio.playSfx('lane', { rate: 1.25 });
        }
        this.wallRunSide = wr.side;
        this.playerY = THREE.MathUtils.lerp(this.playerY, 1.32, Math.min(1, dt * 12));
        this.velY = 0;
        this.jumpCount = 0;
      } else if (this.wallRunSide !== 0) {
        this.wallRunSide = 0;
      }
    } else if (this.wallRunSide !== 0) {
      this.wallRunSide = 0;
    }
  }

  private processBufferedInputs(): void {
    if (!this.ziplineActive) {
      const laneAct = this.input.consume((a) => a === 'left' || a === 'right');
      if (laneAct) {
        if (laneAct === 'left' && this.lane > -1) {
          this.startLaneChange((this.lane - 1) as LaneIndex);
          this.audio.playSfx('lane', { jitter: 0.08 });
        } else if (laneAct === 'right' && this.lane < 1) {
          this.startLaneChange((this.lane + 1) as LaneIndex);
          this.audio.playSfx('lane', { jitter: 0.08 });
        }
      }
    }

    // Jump or Double Jump
    if (this.jumpCount < 2 && !this.ziplineActive) {
      const jumpAct = this.input.consume((a) => a === 'jump');
      if (jumpAct) {
        this.slideTimer = 0;
        this.pendingAirSlide = false;
        this.wallRunSide = 0;
        if (this.jumpCount === 0) {
          this.velY = JUMP_VEL;
          this.jumpCount = 1;
          this.audio.playSfx('jump', { jitter: 0.05 });
          this.world.spawnBurst(this.playerX, 0.1, this.playerZ, 7, 0xd8d4c5, 3.0, 2.5);
        } else {
          this.velY = DOUBLE_JUMP_VEL;
          this.jumpCount = 2;
          this.audio.playSfx('double_jump', { jitter: 0.05 });
          this.world.spawnBurst(this.playerX, this.playerY + 0.3, this.playerZ, 10, 0xffe4b5, 4.0, 2.0);
        }
      }
    }

    // Slide (while in the air, fast-drops quickly and automatically slides on landing)
    if (!this.ziplineActive) {
      const slideAct = this.input.consume((a) => a === 'slide');
      if (slideAct) {
        this.wallRunSide = 0;
        if (this.playerY > 0.05) {
          this.velY = Math.min(this.velY, FAST_DROP_VEL);
          this.pendingAirSlide = true;
          this.audio.playSfx('slide', { rate: 1.18, jitter: 0.05 });
        } else {
          this.pendingAirSlide = false;
          this.slideTimer = SLIDE_DURATION;
          this.audio.playSfx('slide', { jitter: 0.06 });
        }
      }
    }

    // Sword Slash
    if (this.slashTimer <= 0.05) {
      const slashAct = this.input.consume((a) => a === 'slash');
      if (slashAct) {
        this.slashTimer = SLASH_DURATION;
        this.hero.triggerSlash();
        this.audio.playSfx('slash', { jitter: 0.07 });
      }
    }
  }

  private checkCoins(dt: number): void {
    const px = this.playerX;
    const py = this.playerY + (this.slideTimer > 0 ? 0.45 : 0.9);
    const pz = this.playerZ;
    const magnetOn = this.coinMagnetTimer > 0;
    const magnetRange = 6.5 + getUpgradeLevel(this.save.upgrades, 'coin_magnet') * 1.2;

    for (const c of this.world.coins) {
      if (!c.active) continue;
      if (magnetOn) {
        const dxM = px - c.x;
        const dyM = py - c.y;
        const dzM = pz - c.z;
        const distSq = dxM * dxM + dyM * dyM + dzM * dzM;
        if (distSq < magnetRange * magnetRange) {
          c.x += dxM * Math.min(1, dt * 12);
          c.y += dyM * Math.min(1, dt * 12);
          c.z += dzM * Math.min(1, dt * 12);
          c.mesh.position.set(c.x, c.y, c.z);
        }
      }

      const dz = Math.abs(c.z - pz);
      if (dz > 1.25) continue;
      const dx = Math.abs(c.x - px);
      const dy = Math.abs(c.y + 0.35 - py);
      if (dx < 1.15 && dy < 1.25) {
        c.active = false;
        c.mesh.visible = false;
        this.runCoins += 1;
        this.lanternFlame = Math.min(1.0, this.lanternFlame + 0.14);
        this.audio.playSfx('coin', { jitter: 0.09 });
        this.world.spawnBurst(c.x, c.y + 0.35, c.z, 6, 0x2ed593, 3.2, 3.5);
      }
    }
  }

  private checkPowerups(): void {
    const px = this.playerX;
    const py = this.playerY + 0.9;
    const pz = this.playerZ;
    for (const pu of this.world.powerups) {
      if (!pu.active) continue;
      if (Math.abs(pu.z - pz) < 1.3 && Math.abs(pu.x - px) < 1.2 && Math.abs(pu.y - py) < 1.5) {
        pu.active = false;
        pu.mesh.visible = false;
        this.audio.playSfx('double_jump', { rate: 1.28 });
        if (pu.kind === 'dragon_dash') {
          this.dragonDashTimer = 4.0 + getUpgradeLevel(this.save.upgrades, 'dragon_dash') * 0.7;
          this.showPowerupMessage('DRAGON DASH!');
          this.world.spawnBurst(pu.x, pu.y, pu.z, 16, 0xff5c33, 5.5, 4.5);
        } else if (pu.kind === 'coin_magnet') {
          this.coinMagnetTimer = 7.0 + getUpgradeLevel(this.save.upgrades, 'coin_magnet') * 1.4;
          this.showPowerupMessage('COIN MAGNET!');
          this.world.spawnBurst(pu.x, pu.y, pu.z, 16, 0x2ed593, 5.5, 4.5);
        } else if (pu.kind === 'shadow_decoy') {
          this.shadowDecoyCharges = Math.min(2, this.shadowDecoyCharges + 1);
          this.showPowerupMessage('SHADOW DECOY!');
          this.world.spawnBurst(pu.x, pu.y, pu.z, 16, 0x9b4dff, 5.5, 4.5);
        }
      }
    }
  }

  private checkObstacles(): void {
    if (this.ziplineActive) return;

    const px = this.playerX;
    const pz = this.playerZ;
    const playerBottom = this.playerY;
    const playerTop = this.playerY + (this.slideTimer > 0 ? 0.82 : 1.68);
    const isSlashing = this.slashTimer > 0;
    const dashSmash = this.dragonDashTimer > 0;

    for (const obs of this.world.obstacles) {
      if (!obs.active || obs.broken || obs.hit) continue;

      const obsX = LANE_X[obs.lane];
      const dx = Math.abs(obsX - px);
      if (dx > 0.95) continue;

      const dz = pz - obs.z;

      // Dragon Dash smashes through ANY obstacle invincibly!
      if (dashSmash && Math.abs(dz) < 1.5) {
        obs.broken = true;
        obs.active = false;
        obs.mesh.visible = false;
        this.runCoins += 2;
        this.triggerShake(0.12, 0.22);
        this.audio.playSfx('shatter', { jitter: 0.08 });
        this.world.spawnBurst(obsX, 1.0, obs.z, 14, 0xff7b42, 6.2, 4.8);
        continue;
      }

      // Generous forward slash reach for breakable Shoji Gates
      if (obs.kind === 'shoji_gate' && isSlashing && dz > -0.8 && dz < 3.4) {
        obs.broken = true;
        obs.active = false;
        obs.mesh.visible = false;
        this.runCoins += 3;
        this.triggerShake(0.14, 0.22);
        this.audio.playSfx('shatter', { jitter: 0.06 });
        this.world.spawnBurst(obsX, 1.15, obs.z, 18, 0xf2e8cf, 6.5, 5.2);
        this.world.spawnBurst(obsX, 1.15, obs.z, 8, 0xd9303e, 5.5, 4.5);
        continue;
      }

      if (Math.abs(dz) > 0.78) continue;

      let collided = false;
      if (obs.kind === 'fallen_log') {
        if (playerBottom < 0.72) collided = true;
      } else if (obs.kind === 'low_beam') {
        if (playerTop > 1.16 && playerBottom < 2.0) collided = true;
      } else if (obs.kind === 'shoji_gate') {
        if (playerBottom < 2.2) collided = true;
      } else if (obs.kind === 'spike_trap') {
        if (playerBottom < 0.85) collided = true;
      } else if (obs.kind === 'snow_boulder') {
        if (playerBottom < 1.45) collided = true;
      } else if (obs.kind === 'fire_jet') {
        if (playerBottom < 1.95) collided = true;
      }

      if (collided) {
        obs.hit = true;
        if (this.invulnTimer > 0) continue;
        this.handleObstacleHit(obsX, obs.z);
        return;
      }
    }
  }

  private handleObstacleHit(obsX: number, obsZ: number): void {
    this.world.spawnBurst(obsX, 0.8, obsZ, 12, 0xff4757, 5.0, 4.0);
    navigator.vibrate?.(35);

    // Shadow Decoy absorbs a hit cleanly!
    if (this.shadowDecoyCharges > 0) {
      this.shadowDecoyCharges--;
      this.invulnTimer = 0.85;
      this.showPowerupMessage('DECOY SAVED YOU!');
      this.triggerShake(0.22, 0.32);
      this.audio.playSfx('shatter', { rate: 1.2 });
      this.world.spawnBurst(this.playerX, 1.0, this.playerZ, 18, 0x9b4dff, 6.0, 4.5);
      return;
    }

    if (this.stumbleTimer > 0) {
      this.triggerGameOver('You stumbled twice — the Shadow Demon caught you!');
    } else {
      const decoyLv = getUpgradeLevel(this.save.upgrades, 'shadow_decoy');
      this.stumbleTimer = Math.max(3.5, STUMBLE_RECOVERY_TIME - decoyLv * 0.45);
      // Show shadow demon closer at bottom edge + red edge glow for exactly 2 seconds!
      this.demonSurgeTimer = DEMON_SURGE_DURATION;
      this.invulnTimer = 0.75;
      this.speed = Math.max(BASE_SPEED, this.speed * 0.86);
      this.triggerShake(0.32, 0.48);
      this.demon.setMode('close');
      this.audio.playSfx('stumble');
    }
  }

  private triggerGameOver(reason: string): void {
    this.screen = 'gameover';
    this.ziplineActive = false;
    this.audio.updateDynamicWind(0, this.biome, false, false);
    this.input.setEnabled(false);
    this.triggerShake(0.45, 0.65);
    this.hero.setState('fall');
    this.demon.setMode('caught');
    this.audio.playSfx('gameover');
    navigator.vibrate?.([40, 30, 80]);

    const isNewBest = this.distance > this.save.bestDistance;
    if (isNewBest) this.save.bestDistance = this.distance;
    if (!this.runCoinsBanked) {
      this.save.totalCoins += this.runCoins;
      this.runCoinsBanked = true;
    }
    void persistPlayerSave(this.save);

    this.ui.showGameOver(this.distance, this.runCoins, this.save, isNewBest, reason);
    this.ui.renderShop(this.save);
    this.ui.setScreen('gameover', this.save, this.biome);

    const adReady = this.ads.isRewardedReady();
    this.ui.setGameOverAdOffers(
      adReady && !this.continueUsedThisRun,
      adReady && !this.doubleCoinsUsedThisRun,
      this.runCoins,
    );
  }

  private async handleAdContinue(): Promise<void> {
    if (this.screen !== 'gameover' || this.continueUsedThisRun || !this.ads.isRewardedReady()) return;
    const rewarded = await this.ads.showRewardedAd({
      onBeforeShow: () => {
        this.adOpen = true;
        this.audio.setPaused(true);
      },
      onAfterClose: () => {
        this.adOpen = false;
        this.audio.setPaused(false);
        this.timer.reset();
      },
    });
    if (!rewarded) {
      const adReady = this.ads.isRewardedReady();
      this.ui.setGameOverAdOffers(adReady && !this.continueUsedThisRun, adReady && !this.doubleCoinsUsedThisRun, this.runCoins);
      return;
    }

    // Resume run with 3 seconds of safety/invincibility!
    this.continueUsedThisRun = true;
    // Un-bank runCoins so they will be cleanly banked once when the run truly ends
    if (this.runCoinsBanked) {
      this.save.totalCoins = Math.max(0, this.save.totalCoins - this.runCoins);
      this.runCoinsBanked = false;
    }
    this.shopOpen = false;
    this.shopPreviewExpanded = false;
    this.adOpen = false;
    this.focusGameCanvas();
    this.screen = 'playing';
    this.fallingInPit = false;
    this.ziplineActive = false;
    this.ziplineCamBlend = 0;
    this.wallRunSide = 0;
    this.playerY = 0;
    this.velY = 0;
    this.jumpCount = 0;
    this.slideTimer = 0;
    this.pendingAirSlide = false;
    this.laneMoveDuration = 0;
    this.playerX = LANE_X[this.lane];
    this.stumbleTimer = 0;
    this.demonSurgeTimer = 0;
    this.invulnTimer = 3.0;
    this.accumulator = 0;
    this.timer.reset();
    this.hero.resetPose();
    this.hero.group.position.set(this.playerX, 0, this.playerZ);
    this.hero.setState('run');
    this.demon.setMode('far');
    this.input.clearBuffer();
    this.input.setEnabled(true);
    this.ui.setScreen('playing', this.save, this.biome);
    this.world.spawnBurst(this.playerX, 1.0, this.playerZ, 18, 0x2ed593, 5.5, 4.2);
    this.audio.playSfx('double_jump', { rate: 1.2 });
  }

  private async handleAdDouble(): Promise<void> {
    if (this.screen !== 'gameover' || this.doubleCoinsUsedThisRun || this.runCoins <= 0 || !this.ads.isRewardedReady()) return;
    const rewarded = await this.ads.showRewardedAd({
      onBeforeShow: () => {
        this.adOpen = true;
        this.audio.setPaused(true);
      },
      onAfterClose: () => {
        this.adOpen = false;
        this.audio.setPaused(false);
        this.timer.reset();
      },
    });
    if (!rewarded) {
      const adReady = this.ads.isRewardedReady();
      this.ui.setGameOverAdOffers(adReady && !this.continueUsedThisRun, adReady && !this.doubleCoinsUsedThisRun, this.runCoins);
      return;
    }

    this.doubleCoinsUsedThisRun = true;
    const bonus = this.runCoins;
    this.runCoins *= 2;
    this.save.totalCoins += bonus;
    void persistPlayerSave(this.save);
    this.audio.playSfx('coin', { rate: 1.2 });
    this.ui.showGameOver(
      this.distance,
      this.runCoins,
      this.save,
      this.distance >= this.save.bestDistance && this.distance > 0,
      'Run coins doubled!',
    );
    this.ui.renderShop(this.save);
    const adReady = this.ads.isRewardedReady();
    this.ui.setGameOverAdOffers(adReady && !this.continueUsedThisRun, false, this.runCoins);
  }

  private triggerShake(duration: number, intensity: number): void {
    this.shakeTimer = Math.max(this.shakeTimer, duration);
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  private updateCamera(dt: number): void {
    const isPortrait = this.camera.aspect < 0.85;

    if (this.shopOpen) {
      const targetPos = this.shopPreviewExpanded
        ? isPortrait
          ? new THREE.Vector3(0, 1.32, 2.85)
          : new THREE.Vector3(0, 1.28, 2.75)
        : isPortrait
          ? new THREE.Vector3(0, 1.55, 3.6)
          : new THREE.Vector3(-0.75, 1.38, 3.15);
      const targetLook = this.shopPreviewExpanded
        ? new THREE.Vector3(0, 0.92, 0)
        : isPortrait
          ? new THREE.Vector3(0, 0.75, 0)
          : new THREE.Vector3(0.48, 0.98, 0);
      this.camPos.lerp(targetPos, Math.min(1, dt * 9));
      this.camLook.lerp(targetLook, Math.min(1, dt * 9));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      return;
    }

    if (this.screen === 'title') {
      const t = Math.min(1, this.introTime / 2.2);
      const ease = 1 - Math.pow(1 - t, 3);
      const sway = Math.sin(this.introTime * 0.7) * 0.35;
      const distZ = isPortrait ? 5.6 : 4.6;
      const targetPos = new THREE.Vector3(
        THREE.MathUtils.lerp(2.2, 1.35, ease) + sway * 0.3,
        THREE.MathUtils.lerp(4.4, 2.35, ease),
        THREE.MathUtils.lerp(11.5, distZ, ease),
      );
      const targetLook = new THREE.Vector3(0, 1.45, -6.5);
      this.camPos.lerp(targetPos, Math.min(1, dt * 6));
      this.camLook.lerp(targetLook, Math.min(1, dt * 6));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      return;
    }

    // Smoothly blend into cinematic lower-side camera on zipline so rope NEVER covers Kai
    const zipTarget = this.ziplineActive ? 1.0 : 0.0;
    this.ziplineCamBlend = THREE.MathUtils.lerp(this.ziplineCamBlend, zipTarget, Math.min(1, dt * 5.2));

    const backOffset = isPortrait ? 7.4 : 6.0;
    const heightOffset = isPortrait ? 4.35 : 3.65;

    const normPosX = this.playerX * 0.52;
    const normPosY = heightOffset + Math.max(0, this.playerY * 0.35);
    const normPosZ = this.playerZ + backOffset;

    const normLookX = this.playerX * 0.35;
    const normLookY = 1.35 + Math.max(0, this.playerY * 0.2);
    const normLookZ = this.playerZ - 12.0;

    // Cinematic lower & side offset while zipping across the misty river gorge
    const zipSideX = isPortrait ? 2.75 : 3.55;
    const zipPosY = Math.max(1.85, this.playerY + 0.35);
    const zipPosZ = this.playerZ + (isPortrait ? 4.9 : 4.2);

    const zipLookX = 0;
    const zipLookY = this.playerY + 1.25;
    const zipLookZ = this.playerZ - 5.2;

    const b = this.ziplineCamBlend;
    const desiredPos = new THREE.Vector3(
      THREE.MathUtils.lerp(normPosX, zipSideX, b),
      THREE.MathUtils.lerp(normPosY, zipPosY, b),
      THREE.MathUtils.lerp(normPosZ, zipPosZ, b),
    );
    const desiredLook = new THREE.Vector3(
      THREE.MathUtils.lerp(normLookX, zipLookX, b),
      THREE.MathUtils.lerp(normLookY, zipLookY, b),
      THREE.MathUtils.lerp(normLookZ, zipLookZ, b),
    );

    this.camPos.lerp(desiredPos, Math.min(1, dt * 11));
    this.camLook.lerp(desiredLook, Math.min(1, dt * 12));

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTimer > 0) {
      const mag = this.shakeIntensity * (this.shakeTimer / 0.45);
      shakeX = (Math.random() - 0.5) * mag;
      shakeY = (Math.random() - 0.5) * mag;
    }

    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    this.camera.lookAt(this.camLook);
  }

  private handleResize(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.fov = this.camera.aspect < 0.85 ? 64 : 54;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  private onResize = (): void => {
    this.handleResize();
  };

  private onVisibility = (): void => {
    if (document.hidden) {
      this.audio.setPaused(true);
      if (this.screen === 'playing') this.pause();
    } else {
      this.audio.setPaused(false);
    }
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    if (this.screen === 'playing') this.pause();
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.unsubscribeAutoSave?.();
    this.input.dispose();
    this.audio.dispose();
    this.renderer.dispose();
  }
}
