import * as THREE from 'three';
import { BambooTempleScenery, type BambooPBRTextures } from './bambooScenery';
import type { GraphicsQuality, LaneIndex, ObstacleKind, PowerupKind, WorldBiome } from './types';

export const LANE_WIDTH = 2.4;
export const LANE_X: Record<LaneIndex, number> = {
  [-1]: -LANE_WIDTH,
  [0]: 0,
  [1]: LANE_WIDTH,
};

const SEGMENT_LENGTH = 16;
const SEGMENT_COUNT = 12;
const TRACK_WIDTH = 7.8;

export const WORLD_BIOME_INTERVAL = 500;
export const BIOME_ORDER: WorldBiome[] = ['bamboo', 'frozen', 'lava', 'moonlit'];

export function getBiomeForDistance(meters: number): WorldBiome {
  const idx = Math.floor(Math.max(0, meters) / WORLD_BIOME_INTERVAL) % BIOME_ORDER.length;
  return BIOME_ORDER[idx];
}

export interface ActiveObstacle {
  active: boolean;
  kind: ObstacleKind;
  lane: LaneIndex;
  z: number;
  width: number;
  height: number;
  broken: boolean;
  hit: boolean;
  mesh: THREE.Object3D;
  spikeBlades?: THREE.Object3D;
  spikeProgress: number;
  flameCone?: THREE.Object3D;
  flamePhase?: number;
  rollSpeed?: number;
}

export interface ActiveCoin {
  active: boolean;
  lane: LaneIndex;
  x: number;
  y: number;
  z: number;
  mesh: THREE.Object3D;
}

export interface ActivePowerup {
  active: boolean;
  kind: PowerupKind;
  lane: LaneIndex;
  x: number;
  y: number;
  z: number;
  mesh: THREE.Object3D;
}

export interface ZiplineSection {
  active: boolean;
  zStart: number; // entry tower (higher Z, closer to start)
  zEnd: number;   // exit tower (lower Z, further down -Z)
  span: number;
  ropeStartY: number;
  ropeEndY: number;
  group: THREE.Group;
  entryTower: THREE.Group;
  handleGroup: THREE.Group;
}

export interface WallRunSection {
  active: boolean;
  zStart: number;
  zEnd: number;
  side: -1 | 1;
  group: THREE.Group;
}

type SectionTheme = 'shrine_grove' | 'waterfall_gorge' | 'statue_courtyard' | 'pagoda_terrace' | 'bridge_stream';

interface TrackSegment {
  group: THREE.Group;
  deck: THREE.Mesh;
  leftCurb: THREE.Mesh;
  rightCurb: THREE.Mesh;
  bankL: THREE.Mesh;
  bankR: THREE.Mesh;
  lanternL: THREE.Object3D;
  lanternR: THREE.Object3D;
  bambooLanternL: THREE.Object3D;
  bambooLanternR: THREE.Object3D;
  torii: THREE.Object3D;
  toriiShouldShow: boolean;
  // Middle-distance pooled landmarks per segment (Frozen/Lava/Moonlit)
  pagodaL: THREE.Object3D;
  pagodaR: THREE.Object3D;
  fortressL: THREE.Object3D;
  fortressR: THREE.Object3D;
  statueL: THREE.Object3D;
  statueR: THREE.Object3D;
  bridgeL: THREE.Object3D;
  bridgeR: THREE.Object3D;
  waterfallL: THREE.Group;
  waterfallR: THREE.Group;
  // Dedicated Bamboo Temple multi-depth landmarks
  bPagodaL: THREE.Object3D;
  bPagodaR: THREE.Object3D;
  bBgPagodaL: THREE.Object3D;
  bBgPagodaR: THREE.Object3D;
  bShrineL: THREE.Object3D;
  bShrineR: THREE.Object3D;
  bStatueL: THREE.Object3D;
  bStatueR: THREE.Object3D;
  bBridgeL: THREE.Object3D;
  bBridgeR: THREE.Object3D;
  bWaterfallL: THREE.Group;
  bWaterfallR: THREE.Group;
  bPondL: THREE.Group;
  bPondR: THREE.Group;
  zStart: number;
  hasGap: boolean;
  gapZMin: number;
  gapZMax: number;
  isGorgeHidden: boolean;
  theme: SectionTheme;
}

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  life: number;
  maxLife: number;
  scale: number;
  color: THREE.Color;
}

interface DriftItem {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  phase: number;
  scale: number;
}

interface OcclusionUniforms {
  uOccCamPos: { value: THREE.Vector3 };
  uOccKaiPos: { value: THREE.Vector3 };
  uOccEnabled: { value: number };
}

function attachOcclusionFade(mat: THREE.Material, occ: OcclusionUniforms, keySuffix: string): void {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return;
  if (mat.userData.__occPatched) return;
  mat.userData.__occPatched = true;
  const prevCompile = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey ? prevKey() : 'std'}_occ_${keySuffix}`;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uOccCamPos = occ.uOccCamPos;
    shader.uniforms.uOccKaiPos = occ.uOccKaiPos;
    shader.uniforms.uOccEnabled = occ.uOccEnabled;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOccWorldPos;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 occWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          occWp = instanceMatrix * occWp;
        #endif
        occWp = modelMatrix * occWp;
        vOccWorldPos = occWp.xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uOccCamPos;
        uniform vec3 uOccKaiPos;
        uniform float uOccEnabled;
        varying vec3 vOccWorldPos;
        float occBayer4(vec2 p) {
          vec2 c = floor(mod(p, 4.0));
          int idx = int(c.x) + int(c.y) * 4;
          if (idx == 0) return 0.0625;
          if (idx == 1) return 0.5625;
          if (idx == 2) return 0.1875;
          if (idx == 3) return 0.6875;
          if (idx == 4) return 0.8125;
          if (idx == 5) return 0.3125;
          if (idx == 6) return 0.9375;
          if (idx == 7) return 0.4375;
          if (idx == 8) return 0.2500;
          if (idx == 9) return 0.7500;
          if (idx == 10) return 0.1250;
          if (idx == 11) return 0.6250;
          if (idx == 12) return 1.0000;
          if (idx == 13) return 0.5000;
          if (idx == 14) return 0.8750;
          return 0.3750;
        }`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        if (uOccEnabled > 0.5) {
          vec3 seg = uOccKaiPos - uOccCamPos;
          float segLenSq = max(dot(seg, seg), 0.001);
          float t = dot(vOccWorldPos - uOccCamPos, seg) / segLenSq;
          if (t > 0.02 && t < 0.93) {
            vec3 proj = uOccCamPos + seg * t;
            float dist = length(vOccWorldPos - proj);
            float radius = mix(2.75, 1.45, t);
            if (dist < radius) {
              float vis = smoothstep(radius * 0.35, radius, dist);
              if (vis < occBayer4(gl_FragCoord.xy)) discard;
            }
          }
        }`,
      );
  };
}

function createBraidedRopeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8b6d46';
  ctx.fillRect(0, 0, 64, 128);
  // Braided diagonal hemp strands
  for (let y = -64; y < 192; y += 16) {
    ctx.strokeStyle = '#c4a472';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(64, y + 32);
    ctx.stroke();

    ctx.strokeStyle = '#5a4327';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, y + 8);
    ctx.lineTo(64, y + 40);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 36);
  return tex;
}

export class BambooTempleWorld {
  readonly group = new THREE.Group();
  readonly obstacles: ActiveObstacle[] = [];
  readonly coins: ActiveCoin[] = [];
  readonly powerups: ActivePowerup[] = [];

  // Active special traversal sections (pooled & recycled)
  readonly ziplineSection: ZiplineSection;
  readonly wallRunSection: WallRunSection;

  // Glowing Portal Torii Gate every 500m (transitions between all 4 worlds)
  private portalToriiGroup = new THREE.Group();
  private portalGlowMat: THREE.MeshBasicMaterial;
  private portalRingMat: THREE.MeshBasicMaterial;
  private currentPortalDistance = WORLD_BIOME_INTERVAL;

  private segments: TrackSegment[] = [];
  private templates = new Map<string, THREE.Object3D>();
  private obstaclePools = new Map<Exclude<ObstacleKind, 'bridge_gap'>, THREE.Object3D[]>();
  private coinPool: THREE.Object3D[] = [];
  private powerupPool: Array<{ kind: PowerupKind; mesh: THREE.Object3D }> = [];

  private deckMat: THREE.MeshStandardMaterial;
  private bankMat: THREE.MeshStandardMaterial;
  private curbMat: THREE.MeshStandardMaterial;
  private cliffRockMat: THREE.MeshStandardMaterial;

  // Dedicated semi-realistic cinematic Bamboo Temple scenery system
  private bambooScenery: BambooTempleScenery;

  // Frozen Fortress snow bushes (never shown in Bamboo Temple)
  private bushInstanced: THREE.InstancedMesh;
  private bushMat: THREE.MeshStandardMaterial;
  private bushBaseMatrices: THREE.Matrix4[] = [];
  private bushZOffsets: number[] = [];

  private pineInstanced: THREE.InstancedMesh;
  private pineBaseMatrices: THREE.Matrix4[] = [];
  private pineZOffsets: number[] = [];

  // Shared jagged cliff / volcanic spire instanced mesh (Frozen cliffs & Lava Cave spires)
  private cliffInstanced: THREE.InstancedMesh;
  private cliffInstMat: THREE.MeshStandardMaterial;
  private cliffBaseMatrices: THREE.Matrix4[] = [];
  private cliffZOffsets: number[] = [];

  // Lava Caves: flanking glowing lava rivers (2 draw calls total, tracks Kai)
  private lavaRiversGroup = new THREE.Group();
  private lavaRiverMat: THREE.ShaderMaterial;

  // Moonlit Village: instanced traditional rooftops + warm glowing paper lanterns
  private rooftopInstanced: THREE.InstancedMesh;
  private rooftopBaseMatrices: THREE.Matrix4[] = [];
  private rooftopZOffsets: number[] = [];

  private villageLanternInstanced: THREE.InstancedMesh;
  private villageLanternBaseMatrices: THREE.Matrix4[] = [];
  private villageLanternZOffsets: number[] = [];

  private mountainInstanced: THREE.InstancedMesh;
  private mountainMat: THREE.MeshStandardMaterial;
  private mountainBaseMatrices: THREE.Matrix4[] = [];
  private mountainZOffsets: number[] = [];

  // Atmospheric instanced drifting leaves, falling snow, frozen ground fog, rising embers/fireflies, and soaring birds
  private leafInstanced: THREE.InstancedMesh;
  private leafData: DriftItem[] = [];
  private snowInstanced: THREE.InstancedMesh;
  private snowData: DriftItem[] = [];
  private frostFogInstanced: THREE.InstancedMesh;
  private frostFogData: DriftItem[] = [];
  private emberInstanced: THREE.InstancedMesh;
  private emberMat: THREE.MeshBasicMaterial;
  private emberData: DriftItem[] = [];
  private birdInstanced: THREE.InstancedMesh;
  private birdData: DriftItem[] = [];

  // Animated waterfall & gorge river shaders
  private waterfallMat: THREE.ShaderMaterial;
  private gorgeRiverMat!: THREE.ShaderMaterial;
  private gorgeMistMat!: THREE.ShaderMaterial;
  private shaderTime = { value: 0 };
  private waterfallModeUniform = { value: 0 }; // 0=water, 1=ice, 2=lava

  // Occlusion shader uniforms updated each frame
  private occUniforms: OcclusionUniforms = {
    uOccCamPos: { value: new THREE.Vector3(0, 4, 7) },
    uOccKaiPos: { value: new THREE.Vector3(0, 1, 0) },
    uOccEnabled: { value: 1.0 },
  };

  // Particles & speed lines
  private particles: Particle[] = [];
  private particleMesh: THREE.InstancedMesh;
  private speedLinesMesh: THREE.InstancedMesh;
  private speedLineData: Array<{ x: number; y: number; z: number; speed: number }> = [];

  // Reusable scratch colors (zero per-frame allocations)
  private tmpColorA = new THREE.Color();
  private tmpColorB = new THREE.Color();

  private dummy = new THREE.Object3D();
  private lastSpawnZ = -26;
  private segmentCounter = 0;
  private elapsed = 0;
  private nextWallRunZ = -82;
  private nextZiplineZ = -145;
  private nextPowerupZ = -65;
  private biome: WorldBiome = 'bamboo';

  constructor(
    propsScene: THREE.Group,
    bambooPropsScene: THREE.Group,
    stoneTex: THREE.Texture,
    bambooTex: THREE.Texture,
    bambooPbr: BambooPBRTextures,
  ) {
    this.group.name = 'BambooTempleWorld';

    for (const srcScene of [propsScene, bambooPropsScene]) {
      for (const child of srcScene.children) {
        child.traverse((c) => {
          if (c instanceof THREE.Mesh && c.material) {
            const mats = Array.isArray(c.material) ? c.material : [c.material];
            mats.forEach((m, idx) => attachOcclusionFade(m, this.occUniforms, `prop_${child.name}_${idx}`));
          }
        });
        this.templates.set(child.name, child);
      }
    }

    const totalSpan = SEGMENT_LENGTH * SEGMENT_COUNT;

    // Dedicated semi-realistic cinematic Bamboo Temple scenery (real bamboo, leaves, ferns, grass, mossy rocks, PBR stone, sunbeams, valley mist, distant mountains)
    this.bambooScenery = new BambooTempleScenery(
      bambooPbr,
      this.shaderTime,
      this.occUniforms,
      attachOcclusionFade,
      TRACK_WIDTH,
      totalSpan,
    );
    this.group.add(this.bambooScenery.group);

    stoneTex.wrapS = THREE.RepeatWrapping;
    stoneTex.wrapT = THREE.RepeatWrapping;
    stoneTex.colorSpace = THREE.SRGBColorSpace;
    stoneTex.repeat.set(2.2, 4.0);

    bambooTex.wrapS = THREE.RepeatWrapping;
    bambooTex.wrapT = THREE.RepeatWrapping;
    bambooTex.colorSpace = THREE.SRGBColorSpace;
    bambooTex.repeat.set(1, 5);

    this.deckMat = new THREE.MeshStandardMaterial({
      map: stoneTex,
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.06,
    });
    this.curbMat = new THREE.MeshStandardMaterial({
      color: 0x3b4744,
      emissive: 0x000000,
      emissiveIntensity: 0.0,
      roughness: 0.88,
    });
    const laneLineMat = new THREE.MeshStandardMaterial({
      color: 0x263532,
      roughness: 0.9,
    });
    this.bankMat = new THREE.MeshStandardMaterial({
      color: 0x244032,
      roughness: 0.94,
    });
    this.cliffRockMat = new THREE.MeshStandardMaterial({
      color: 0x394642,
      roughness: 0.92,
    });

    // Animated waterfall shader (0=jade water, 1=frozen ice, 2=molten lava)
    this.waterfallMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.shaderTime,
        uMode: this.waterfallModeUniform,
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uMode;
        varying vec2 vUv;
        void main() {
          float isIce = clamp(1.0 - abs(uMode - 1.0), 0.0, 1.0);
          float isLava = clamp(uMode - 1.0, 0.0, 1.0);
          float flow = mix(1.0, 0.05, isIce);
          flow = mix(flow, 0.55, isLava);
          float yScroll = vUv.y * 5.0 + uTime * 2.2 * flow;
          float streak = sin(vUv.x * 24.0) * 0.5 + 0.5;
          float foam = smoothstep(0.55, 0.95, sin(yScroll * 3.1 + streak * 3.0) * 0.5 + 0.5);
          float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
          vec3 waterCol = mix(vec3(0.24, 0.64, 0.68), vec3(0.86, 0.97, 0.98), foam * 0.72 + (1.0 - vUv.y) * 0.25);
          vec3 iceCol = mix(vec3(0.52, 0.80, 0.96), vec3(0.92, 0.98, 1.0), foam * 0.55 + streak * 0.25);
          vec3 lavaCol = mix(vec3(0.75, 0.14, 0.02), vec3(1.0, 0.72, 0.16), foam * 0.8 + streak * 0.2);
          vec3 col = mix(waterCol, iceCol, isIce);
          col = mix(col, lavaCol, isLava);
          gl_FragColor = vec4(col, 0.92 * edge);
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    const deckGeo = new THREE.BoxGeometry(TRACK_WIDTH, 0.6, SEGMENT_LENGTH);
    const curbGeo = new THREE.BoxGeometry(0.45, 0.85, SEGMENT_LENGTH);
    const laneLineGeo = new THREE.BoxGeometry(0.12, 0.03, SEGMENT_LENGTH);
    const bankGeo = new THREE.BoxGeometry(64, 1.2, SEGMENT_LENGTH);
    const cliffGeo = new THREE.BoxGeometry(8.5, 16, 7.5);
    const wfGeo = new THREE.PlaneGeometry(4.2, 15.2);
    const bWfSheetGeo = new THREE.PlaneGeometry(3.8, 12.2);
    const bSplashGeo = new THREE.CircleGeometry(3.2, 16);
    bSplashGeo.rotateX(-Math.PI / 2);
    const pondWaterGeo = new THREE.PlaneGeometry(9.2, 12.8);
    pondWaterGeo.rotateX(-Math.PI / 2);
    const lilyPadGeo = new THREE.CircleGeometry(0.45, 9);
    lilyPadGeo.rotateX(-Math.PI / 2);
    const lilyPadMat = new THREE.MeshStandardMaterial({ color: 0x3b7236, roughness: 0.76 });
    const splashFoamMat = new THREE.MeshBasicMaterial({
      color: 0xdff5f0,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });

    const themes: SectionTheme[] = [
      'shrine_grove',
      'waterfall_gorge',
      'statue_courtyard',
      'pagoda_terrace',
      'bridge_stream',
    ];

    for (let i = 0; i < SEGMENT_COUNT; i++) {
      const segGroup = new THREE.Group();
      const deck = new THREE.Mesh(deckGeo, this.bambooScenery.deckMat);
      deck.position.set(0, -0.3, -SEGMENT_LENGTH / 2);
      deck.receiveShadow = true;
      segGroup.add(deck);

      const bankL = new THREE.Mesh(bankGeo, this.bambooScenery.bankMat);
      bankL.position.set(-TRACK_WIDTH / 2 - 32.2, -0.95, -SEGMENT_LENGTH / 2);
      bankL.receiveShadow = true;
      segGroup.add(bankL);

      const bankR = new THREE.Mesh(bankGeo, this.bambooScenery.bankMat);
      bankR.position.set(TRACK_WIDTH / 2 + 32.2, -0.95, -SEGMENT_LENGTH / 2);
      bankR.receiveShadow = true;
      segGroup.add(bankR);

      for (const lx of [-LANE_WIDTH * 0.5, LANE_WIDTH * 0.5]) {
        const line = new THREE.Mesh(laneLineGeo, laneLineMat);
        line.position.set(lx, 0.31, 0);
        line.receiveShadow = true;
        deck.add(line);
      }

      const leftCurb = new THREE.Mesh(curbGeo, this.bambooScenery.curbMat);
      leftCurb.position.set(-TRACK_WIDTH / 2 - 0.2, 0.08, -SEGMENT_LENGTH / 2);
      leftCurb.receiveShadow = true;
      segGroup.add(leftCurb);

      const rightCurb = new THREE.Mesh(curbGeo, this.bambooScenery.curbMat);
      rightCurb.position.set(TRACK_WIDTH / 2 + 0.2, 0.08, -SEGMENT_LENGTH / 2);
      rightCurb.receiveShadow = true;
      segGroup.add(rightCurb);

      const lanternL = this.cloneTemplate('StoneLantern');
      lanternL.position.set(-TRACK_WIDTH / 2 - 0.85, 0, -SEGMENT_LENGTH * 0.5);
      lanternL.visible = false;
      segGroup.add(lanternL);

      const lanternR = this.cloneTemplate('StoneLantern');
      lanternR.position.set(TRACK_WIDTH / 2 + 0.85, 0, -SEGMENT_LENGTH * 0.5);
      lanternR.visible = false;
      segGroup.add(lanternR);

      const bambooLanternL = this.cloneTemplate('BambooLantern');
      bambooLanternL.position.set(-TRACK_WIDTH / 2 - 0.92, -0.1, -SEGMENT_LENGTH * 0.5);
      segGroup.add(bambooLanternL);

      const bambooLanternR = this.cloneTemplate('BambooLantern');
      bambooLanternR.position.set(TRACK_WIDTH / 2 + 0.92, -0.1, -SEGMENT_LENGTH * 0.5);
      segGroup.add(bambooLanternR);

      const torii = this.cloneTemplate('ToriiGate');
      torii.position.set(0, 0, -SEGMENT_LENGTH * 0.5);
      torii.scale.set(1.12, 1.42, 1.12);
      torii.visible = false;
      segGroup.add(torii);

      const pagodaL = this.cloneTemplate('TempleBuilding');
      pagodaL.position.set(-19.5, -0.35, -SEGMENT_LENGTH * 0.5);
      pagodaL.rotation.y = 0.22;
      pagodaL.visible = false;
      segGroup.add(pagodaL);

      const pagodaR = this.cloneTemplate('TempleBuilding');
      pagodaR.position.set(19.5, -0.35, -SEGMENT_LENGTH * 0.5);
      pagodaR.rotation.y = -0.22;
      pagodaR.visible = false;
      segGroup.add(pagodaR);

      const fortressL = this.cloneTemplate('FortressTower');
      fortressL.position.set(-19.0, -0.35, -SEGMENT_LENGTH * 0.5);
      fortressL.rotation.y = 0.18;
      fortressL.visible = false;
      segGroup.add(fortressL);

      const fortressR = this.cloneTemplate('FortressTower');
      fortressR.position.set(19.0, -0.35, -SEGMENT_LENGTH * 0.5);
      fortressR.rotation.y = -0.18;
      fortressR.visible = false;
      segGroup.add(fortressR);

      const statueL = this.cloneTemplate('GuardianStatue');
      statueL.position.set(-10.2, -0.25, -SEGMENT_LENGTH * 0.45);
      statueL.rotation.y = Math.PI * 0.42;
      statueL.visible = false;
      segGroup.add(statueL);

      const statueR = this.cloneTemplate('GuardianStatue');
      statueR.position.set(10.2, -0.25, -SEGMENT_LENGTH * 0.55);
      statueR.rotation.y = -Math.PI * 0.42;
      statueR.visible = false;
      segGroup.add(statueR);

      const bridgeL = this.cloneTemplate('GardenBridge');
      bridgeL.position.set(-14.5, -0.4, -SEGMENT_LENGTH * 0.5);
      bridgeL.rotation.y = 0.12;
      bridgeL.visible = false;
      segGroup.add(bridgeL);

      const bridgeR = this.cloneTemplate('GardenBridge');
      bridgeR.position.set(14.5, -0.4, -SEGMENT_LENGTH * 0.5);
      bridgeR.rotation.y = -0.12;
      bridgeR.visible = false;
      segGroup.add(bridgeR);

      const makeWaterfall = (side: -1 | 1): THREE.Group => {
        const wfGrp = new THREE.Group();
        const cliff = new THREE.Mesh(cliffGeo, this.cliffRockMat);
        cliff.position.set(0, 7.2, 0);
        wfGrp.add(cliff);
        const water = new THREE.Mesh(wfGeo, this.waterfallMat);
        water.position.set(-side * 4.35, 7.2, 0);
        water.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
        wfGrp.add(water);
        wfGrp.position.set(side * 24.5, -0.6, -SEGMENT_LENGTH * 0.5);
        wfGrp.visible = false;
        return wfGrp;
      };
      const waterfallL = makeWaterfall(-1);
      const waterfallR = makeWaterfall(1);
      segGroup.add(waterfallL, waterfallR);

      // -------------------------------------------------------------
      // DEDICATED BAMBOO TEMPLE MULTI-DEPTH ARCHITECTURAL LANDMARKS
      // -------------------------------------------------------------
      const bPagodaL = this.cloneTemplate('BambooPagoda');
      bPagodaL.position.set(-19.5, -0.35, -SEGMENT_LENGTH * 0.5);
      bPagodaL.rotation.y = 0.28;
      bPagodaL.visible = false;
      segGroup.add(bPagodaL);

      const bPagodaR = this.cloneTemplate('BambooPagoda');
      bPagodaR.position.set(19.5, -0.35, -SEGMENT_LENGTH * 0.5);
      bPagodaR.rotation.y = -0.28;
      bPagodaR.visible = false;
      segGroup.add(bPagodaR);

      // Elevated far-depth background pagodas on misty hillsides
      const bBgPagodaL = this.cloneTemplate('BambooPagoda');
      bBgPagodaL.position.set(-34.0, 2.2, -SEGMENT_LENGTH * 0.45);
      bBgPagodaL.rotation.y = 0.42;
      bBgPagodaL.scale.setScalar(1.22);
      bBgPagodaL.visible = false;
      segGroup.add(bBgPagodaL);

      const bBgPagodaR = this.cloneTemplate('BambooPagoda');
      bBgPagodaR.position.set(34.0, 2.2, -SEGMENT_LENGTH * 0.55);
      bBgPagodaR.rotation.y = -0.42;
      bBgPagodaR.scale.setScalar(1.22);
      bBgPagodaR.visible = false;
      segGroup.add(bBgPagodaR);

      const bShrineL = this.cloneTemplate('BambooShrine');
      bShrineL.position.set(-13.2, -0.32, -SEGMENT_LENGTH * 0.48);
      bShrineL.rotation.y = Math.PI * 0.45;
      bShrineL.visible = false;
      segGroup.add(bShrineL);

      const bShrineR = this.cloneTemplate('BambooShrine');
      bShrineR.position.set(13.2, -0.32, -SEGMENT_LENGTH * 0.52);
      bShrineR.rotation.y = -Math.PI * 0.45;
      bShrineR.visible = false;
      segGroup.add(bShrineR);

      const bStatueL = this.cloneTemplate('BambooStatue');
      bStatueL.position.set(-9.4, -0.30, -SEGMENT_LENGTH * 0.42);
      bStatueL.rotation.y = Math.PI * 0.42;
      bStatueL.visible = false;
      segGroup.add(bStatueL);

      const bStatueR = this.cloneTemplate('BambooStatue');
      bStatueR.position.set(9.4, -0.30, -SEGMENT_LENGTH * 0.58);
      bStatueR.rotation.y = -Math.PI * 0.42;
      bStatueR.visible = false;
      segGroup.add(bStatueR);

      const bBridgeL = this.cloneTemplate('BambooBridge');
      bBridgeL.position.set(-14.2, -0.45, -SEGMENT_LENGTH * 0.5);
      bBridgeL.rotation.y = 0.14;
      bBridgeL.visible = false;
      segGroup.add(bBridgeL);

      const bBridgeR = this.cloneTemplate('BambooBridge');
      bBridgeR.position.set(14.2, -0.45, -SEGMENT_LENGTH * 0.5);
      bBridgeR.rotation.y = -0.14;
      bBridgeR.visible = false;
      segGroup.add(bBridgeR);

      const makeBambooWaterfall = (side: -1 | 1): THREE.Group => {
        const wfGrp = new THREE.Group();
        const cliffMesh = this.cloneTemplate('BambooWaterfallCliff');
        cliffMesh.rotation.y = side === -1 ? Math.PI : 0;
        wfGrp.add(cliffMesh);
        const sheet = new THREE.Mesh(bWfSheetGeo, this.waterfallMat);
        sheet.position.set(-side * 3.15, 6.2, 0);
        sheet.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
        wfGrp.add(sheet);
        const splash = new THREE.Mesh(bSplashGeo, splashFoamMat);
        splash.position.set(-side * 3.9, 0.15, 0);
        wfGrp.add(splash);
        wfGrp.position.set(side * 23.5, -0.45, -SEGMENT_LENGTH * 0.5);
        wfGrp.visible = false;
        return wfGrp;
      };
      const bWaterfallL = makeBambooWaterfall(-1);
      const bWaterfallR = makeBambooWaterfall(1);
      segGroup.add(bWaterfallL, bWaterfallR);

      const makeBambooPond = (side: -1 | 1): THREE.Group => {
        const pGrp = new THREE.Group();
        const rim = this.cloneTemplate('BambooPondRim');
        pGrp.add(rim);
        const water = new THREE.Mesh(pondWaterGeo, this.bambooScenery.pondWaterMat);
        water.position.y = 0.08;
        pGrp.add(water);
        // Floating lily pads on the temple pond
        const padCoords = [
          [-1.5, -2.1, 1.0],
          [1.2, -1.0, 0.85],
          [-0.8, 1.8, 1.15],
          [1.6, 2.2, 0.9],
          [0.1, -3.0, 0.78],
        ];
        for (const [px, pz, ps] of padCoords) {
          const pad = new THREE.Mesh(lilyPadGeo, lilyPadMat);
          pad.position.set(px, 0.12, pz);
          pad.scale.setScalar(ps);
          pGrp.add(pad);
        }
        pGrp.position.set(side * 13.8, -0.38, -SEGMENT_LENGTH * 0.5);
        pGrp.visible = false;
        return pGrp;
      };
      const bPondL = makeBambooPond(-1);
      const bPondR = makeBambooPond(1);
      segGroup.add(bPondL, bPondR);

      this.group.add(segGroup);
      this.segments.push({
        group: segGroup,
        deck,
        leftCurb,
        rightCurb,
        bankL,
        bankR,
        lanternL,
        lanternR,
        bambooLanternL,
        bambooLanternR,
        torii,
        toriiShouldShow: false,
        pagodaL,
        pagodaR,
        fortressL,
        fortressR,
        statueL,
        statueR,
        bridgeL,
        bridgeR,
        waterfallL,
        waterfallR,
        bPagodaL,
        bPagodaR,
        bBgPagodaL,
        bBgPagodaR,
        bShrineL,
        bShrineR,
        bStatueL,
        bStatueR,
        bBridgeL,
        bBridgeR,
        bWaterfallL,
        bWaterfallR,
        bPondL,
        bPondR,
        zStart: 0,
        hasGap: false,
        gapZMin: 0,
        gapZMax: 0,
        isGorgeHidden: false,
        theme: themes[i % themes.length],
      });
    }

    const col = new THREE.Color();

    // -----------------------------------------------------------------
    // FROZEN FORTRESS SNOW BUSHES (Never shown in Bamboo Temple)
    // -----------------------------------------------------------------
    const bushGeo = new THREE.DodecahedronGeometry(0.92, 1);
    this.bushMat = new THREE.MeshStandardMaterial({ color: 0xb8d4e6, roughness: 0.90 });
    attachOcclusionFade(this.bushMat, this.occUniforms, 'bush');
    const bushCount = 160;
    this.bushInstanced = new THREE.InstancedMesh(bushGeo, this.bushMat, bushCount);
    this.bushInstanced.frustumCulled = false;
    this.bushInstanced.visible = false;
    for (let i = 0; i < bushCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (TRACK_WIDTH * 0.5 + 1.1 + (i % 4) * 1.45);
      const z = 16 - (i / bushCount) * totalSpan;
      const s = 0.75 + ((i * 17) % 8) * 0.12;
      this.dummy.position.set(x, 0.15, z);
      this.dummy.rotation.set(0, i * 0.9, 0);
      this.dummy.scale.set(s * 1.35, s * 0.78, s * 1.25);
      this.dummy.updateMatrix();
      this.bushInstanced.setMatrixAt(i, this.dummy.matrix);
      this.bushBaseMatrices.push(this.dummy.matrix.clone());
      this.bushZOffsets.push(z);
      col.setHSL(0.34 + ((i * 3) % 5) * 0.014, 0.45, 0.26 + ((i * 7) % 5) * 0.04);
      this.bushInstanced.setColorAt(i, col);
    }
    this.bushInstanced.instanceMatrix.needsUpdate = true;
    if (this.bushInstanced.instanceColor) this.bushInstanced.instanceColor.needsUpdate = true;
    this.group.add(this.bushInstanced);

    // -----------------------------------------------------------------
    // WORLD 2: SNOW PINE FOREST (InstancedMesh, Frozen Fortress)
    // -----------------------------------------------------------------
    const pineGeo = new THREE.ConeGeometry(2.1, 11.5, 7);
    pineGeo.translate(0, 5.75, 0);
    const pineMat = new THREE.MeshStandardMaterial({ color: 0xdcebf4, roughness: 0.75 });
    attachOcclusionFade(pineMat, this.occUniforms, 'pine');
    const pineCount = 180;
    this.pineInstanced = new THREE.InstancedMesh(pineGeo, pineMat, pineCount);
    this.pineInstanced.frustumCulled = false;
    this.pineInstanced.visible = false;
    for (let i = 0; i < pineCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const depthRow = (i % 6) * 2.4;
      const x = side * (TRACK_WIDTH * 0.5 + 2.4 + depthRow + ((i * 29) % 10) * 0.25);
      const z = 16 - (i / pineCount) * totalSpan;
      const sy = 0.75 + ((i * 13) % 8) * 0.12;
      const sx = 0.8 + ((i * 11) % 6) * 0.1;
      this.dummy.position.set(x, -0.5, z);
      this.dummy.rotation.set(0, i * 0.8, 0);
      this.dummy.scale.set(sx, sy, sx);
      this.dummy.updateMatrix();
      this.pineInstanced.setMatrixAt(i, this.dummy.matrix);
      this.pineBaseMatrices.push(this.dummy.matrix.clone());
      this.pineZOffsets.push(z);
      col.setHSL(0.54 + ((i * 3) % 4) * 0.02, 0.26, 0.36 + ((i * 7) % 6) * 0.08);
      this.pineInstanced.setColorAt(i, col);
    }
    this.pineInstanced.instanceMatrix.needsUpdate = true;
    if (this.pineInstanced.instanceColor) this.pineInstanced.instanceColor.needsUpdate = true;
    this.group.add(this.pineInstanced);

    // -----------------------------------------------------------------
    // SHARED CLIFF / VOLCANIC SPIRE FORMATIONS (Frozen Fortress & Lava Caves)
    // -----------------------------------------------------------------
    const spireGeo = new THREE.ConeGeometry(4.2, 18.0, 5);
    spireGeo.translate(0, 8.2, 0);
    this.cliffInstMat = new THREE.MeshStandardMaterial({
      color: 0x8fb4cc,
      roughness: 0.90,
      flatShading: true,
    });
    const cliffCount = 72;
    this.cliffInstanced = new THREE.InstancedMesh(spireGeo, this.cliffInstMat, cliffCount);
    this.cliffInstanced.frustumCulled = false;
    this.cliffInstanced.visible = false;
    for (let i = 0; i < cliffCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (TRACK_WIDTH * 0.5 + 7.5 + (i % 4) * 4.5);
      const z = 16 - (i / cliffCount) * totalSpan;
      const sx = 0.85 + ((i * 7) % 6) * 0.22;
      const sy = 0.65 + ((i * 11) % 7) * 0.20;
      this.dummy.position.set(x, -1.2, z);
      this.dummy.rotation.set(((i % 5) - 2) * 0.05, i * 1.3, side * -0.06);
      this.dummy.scale.set(sx, sy, sx);
      this.dummy.updateMatrix();
      this.cliffInstanced.setMatrixAt(i, this.dummy.matrix);
      this.cliffBaseMatrices.push(this.dummy.matrix.clone());
      this.cliffZOffsets.push(z);
      col.setScalar(0.75 + ((i * 5) % 5) * 0.07);
      this.cliffInstanced.setColorAt(i, col);
    }
    this.cliffInstanced.instanceMatrix.needsUpdate = true;
    if (this.cliffInstanced.instanceColor) this.cliffInstanced.instanceColor.needsUpdate = true;
    this.group.add(this.cliffInstanced);

    // -----------------------------------------------------------------
    // WORLD 3: LAVA CAVES — ANIMATED GLOWING LAVA RIVERS (2 draw calls)
    // -----------------------------------------------------------------
    this.lavaRiverMat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.shaderTime },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float flow = vUv.y * 14.0 - uTime * 1.1;
          float wave = sin(flow + sin(vUv.x * 9.0 + uTime * 0.6) * 1.4) * 0.5 + 0.5;
          float crack = smoothstep(0.42, 0.88, wave);
          float hot = smoothstep(0.78, 0.98, sin(flow * 1.8 - vUv.x * 11.0) * 0.5 + 0.5);
          vec3 crust = vec3(0.24, 0.04, 0.02);
          vec3 magma = vec3(0.95, 0.28, 0.03);
          vec3 core = vec3(1.0, 0.82, 0.22);
          vec3 col = mix(crust, magma, crack);
          col = mix(col, core, hot * 0.85);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const lavaRiverGeo = new THREE.PlaneGeometry(18, 220);
    lavaRiverGeo.rotateX(-Math.PI / 2);
    const lavaL = new THREE.Mesh(lavaRiverGeo, this.lavaRiverMat);
    lavaL.position.set(-TRACK_WIDTH * 0.5 - 9.4, -0.32, -85);
    const lavaR = new THREE.Mesh(lavaRiverGeo, this.lavaRiverMat);
    lavaR.position.set(TRACK_WIDTH * 0.5 + 9.4, -0.32, -85);
    this.lavaRiversGroup.add(lavaL, lavaR);
    this.lavaRiversGroup.visible = false;
    this.group.add(this.lavaRiversGroup);

    // -----------------------------------------------------------------
    // WORLD 4: MOONLIT VILLAGE — ROOFTOPS & GLOWING PAPER LANTERNS
    // -----------------------------------------------------------------
    const roofGeo = new THREE.ConeGeometry(4.4, 3.2, 4);
    roofGeo.rotateY(Math.PI * 0.25);
    roofGeo.translate(0, 1.6, 0);
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x3b4868,
      roughness: 0.68,
      flatShading: true,
    });
    const roofCount = 72;
    this.rooftopInstanced = new THREE.InstancedMesh(roofGeo, roofMat, roofCount);
    this.rooftopInstanced.frustumCulled = false;
    this.rooftopInstanced.visible = false;
    for (let i = 0; i < roofCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const tier = i % 3;
      const x = side * (TRACK_WIDTH * 0.5 + 4.4 + tier * 5.6);
      const y = -1.1 + (tier === 1 ? 1.8 : tier === 2 ? 0.5 : -0.3);
      const z = 16 - (i / roofCount) * totalSpan;
      const sx = 0.95 + ((i * 7) % 5) * 0.16;
      const sy = 0.85 + ((i * 11) % 4) * 0.22;
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0, side * 0.08, 0);
      this.dummy.scale.set(sx, sy, sx * 1.18);
      this.dummy.updateMatrix();
      this.rooftopInstanced.setMatrixAt(i, this.dummy.matrix);
      this.rooftopBaseMatrices.push(this.dummy.matrix.clone());
      this.rooftopZOffsets.push(z);
      col.setHSL(0.61 + ((i * 3) % 4) * 0.015, 0.26, 0.22 + ((i * 5) % 4) * 0.05);
      this.rooftopInstanced.setColorAt(i, col);
    }
    this.rooftopInstanced.instanceMatrix.needsUpdate = true;
    if (this.rooftopInstanced.instanceColor) this.rooftopInstanced.instanceColor.needsUpdate = true;
    this.group.add(this.rooftopInstanced);

    const vLanternGeo = new THREE.SphereGeometry(0.38, 8, 8);
    vLanternGeo.scale(0.85, 1.35, 0.85);
    const vLanternMat = new THREE.MeshBasicMaterial({ color: 0xffc666 });
    const vLanternCount = 64;
    this.villageLanternInstanced = new THREE.InstancedMesh(vLanternGeo, vLanternMat, vLanternCount);
    this.villageLanternInstanced.frustumCulled = false;
    this.villageLanternInstanced.visible = false;
    for (let i = 0; i < vLanternCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (TRACK_WIDTH * 0.5 + 1.35 + (i % 3) * 3.8);
      const y = 2.6 + (i % 3) * 1.35;
      const z = 16 - (i / vLanternCount) * totalSpan;
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(0.85 + (i % 3) * 0.18);
      this.dummy.updateMatrix();
      this.villageLanternInstanced.setMatrixAt(i, this.dummy.matrix);
      this.villageLanternBaseMatrices.push(this.dummy.matrix.clone());
      this.villageLanternZOffsets.push(z);
      col.setHex(i % 3 === 0 ? 0xff7b42 : 0xffd275);
      this.villageLanternInstanced.setColorAt(i, col);
    }
    this.villageLanternInstanced.instanceMatrix.needsUpdate = true;
    if (this.villageLanternInstanced.instanceColor) this.villageLanternInstanced.instanceColor.needsUpdate = true;
    this.group.add(this.villageLanternInstanced);

    // -----------------------------------------------------------------
    // FAR-DISTANCE MOUNTAINS (InstancedMesh, tinted per biome)
    // -----------------------------------------------------------------
    const mtnGeo = new THREE.ConeGeometry(28, 52, 6);
    mtnGeo.translate(0, 24, 0);
    this.mountainMat = new THREE.MeshStandardMaterial({
      color: 0x4b6e6c,
      roughness: 0.96,
      flatShading: true,
    });
    const mtnCount = 26;
    this.mountainInstanced = new THREE.InstancedMesh(mtnGeo, this.mountainMat, mtnCount);
    this.mountainInstanced.frustumCulled = false;
    for (let i = 0; i < mtnCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (46 + ((i * 19) % 5) * 11);
      const z = 24 - (i / mtnCount) * (totalSpan + 60);
      const sx = 0.85 + ((i * 13) % 6) * 0.18;
      const sy = 0.72 + ((i * 17) % 7) * 0.16;
      this.dummy.position.set(x, -4.5, z);
      this.dummy.rotation.set(0, i * 1.1, 0);
      this.dummy.scale.set(sx, sy, sx);
      this.dummy.updateMatrix();
      this.mountainInstanced.setMatrixAt(i, this.dummy.matrix);
      this.mountainBaseMatrices.push(this.dummy.matrix.clone());
      this.mountainZOffsets.push(z);
      col.setHSL(0.49 + ((i * 5) % 4) * 0.015, 0.22, 0.34 + ((i * 7) % 5) * 0.045);
      this.mountainInstanced.setColorAt(i, col);
    }
    this.mountainInstanced.instanceMatrix.needsUpdate = true;
    if (this.mountainInstanced.instanceColor) this.mountainInstanced.instanceColor.needsUpdate = true;
    this.group.add(this.mountainInstanced);

    // -----------------------------------------------------------------
    // ATMOSPHERE: LEAVES (Bamboo), SNOW (Frozen), EMBERS/FIREFLIES (Lava/Moonlit), BIRDS
    // -----------------------------------------------------------------
    const leafGeo = new THREE.PlaneGeometry(0.24, 0.12);
    const leafMat = new THREE.MeshBasicMaterial({ color: 0x7fd476, side: THREE.DoubleSide });
    const leafCount = 72;
    this.leafInstanced = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);
    this.leafInstanced.frustumCulled = false;
    for (let i = 0; i < leafCount; i++) {
      this.leafData.push({
        x: (Math.random() - 0.5) * 22,
        y: 1.2 + Math.random() * 9.5,
        z: -Math.random() * 55,
        vx: (Math.random() - 0.5) * 1.8,
        vy: -0.6 - Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
        scale: 0.7 + Math.random() * 0.7,
      });
      col.setHex(i % 4 === 0 ? 0xd9c868 : 0x6ec96b);
      this.leafInstanced.setColorAt(i, col);
    }
    if (this.leafInstanced.instanceColor) this.leafInstanced.instanceColor.needsUpdate = true;
    this.group.add(this.leafInstanced);

    const snowGeo = new THREE.OctahedronGeometry(0.08, 0);
    const snowMat = new THREE.MeshBasicMaterial({ color: 0xf0f8ff });
    const snowCount = 140;
    this.snowInstanced = new THREE.InstancedMesh(snowGeo, snowMat, snowCount);
    this.snowInstanced.frustumCulled = false;
    this.snowInstanced.visible = false;
    for (let i = 0; i < snowCount; i++) {
      this.snowData.push({
        x: (Math.random() - 0.5) * 24,
        y: 0.5 + Math.random() * 11,
        z: -Math.random() * 50,
        vx: -1.4 + (Math.random() - 0.5) * 1.2,
        vy: -2.2 - Math.random() * 1.4,
        phase: Math.random() * Math.PI * 2,
        scale: 0.65 + Math.random() * 0.85,
      });
    }
    this.group.add(this.snowInstanced);

    // Lightweight pooled low-drifting frost fog wisps (1 InstancedMesh draw call, Frozen Fortress only)
    const fogWispGeo = new THREE.PlaneGeometry(4.4, 1.8);
    fogWispGeo.rotateX(-Math.PI * 0.42);
    const fogWispMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        void main() {
          float d = length((vUv - 0.5) * vec2(2.0, 2.2));
          float alpha = (1.0 - smoothstep(0.12, 1.0, d)) * 0.24;
          gl_FragColor = vec4(0.84, 0.94, 1.0, alpha);
        }
      `,
    });
    const frostFogCount = 32;
    this.frostFogInstanced = new THREE.InstancedMesh(fogWispGeo, fogWispMat, frostFogCount);
    this.frostFogInstanced.frustumCulled = false;
    this.frostFogInstanced.visible = false;
    for (let i = 0; i < frostFogCount; i++) {
      this.frostFogData.push({
        x: (Math.random() - 0.5) * 16,
        y: 0.25 + Math.random() * 1.1,
        z: -Math.random() * 58,
        vx: (Math.random() < 0.5 ? -1 : 1) * (0.8 + Math.random() * 1.1),
        vy: 0,
        phase: Math.random() * Math.PI * 2,
        scale: 0.8 + Math.random() * 0.85,
      });
    }
    this.group.add(this.frostFogInstanced);

    const emberGeo = new THREE.OctahedronGeometry(0.09, 0);
    this.emberMat = new THREE.MeshBasicMaterial({ color: 0xff8c2b });
    const emberCount = 110;
    this.emberInstanced = new THREE.InstancedMesh(emberGeo, this.emberMat, emberCount);
    this.emberInstanced.frustumCulled = false;
    this.emberInstanced.visible = false;
    for (let i = 0; i < emberCount; i++) {
      this.emberData.push({
        x: (Math.random() - 0.5) * 22,
        y: 0.4 + Math.random() * 8.5,
        z: -Math.random() * 52,
        vx: (Math.random() - 0.5) * 1.4,
        vy: 1.4 + Math.random() * 1.8,
        phase: Math.random() * Math.PI * 2,
        scale: 0.6 + Math.random() * 0.9,
      });
    }
    this.group.add(this.emberInstanced);

    const birdGeo = new THREE.BufferGeometry();
    const bVerts = new Float32Array([
      0, 0, -0.35, -0.75, 0.14, 0.12, 0, 0, 0.22,
      0, 0, -0.35, 0, 0, 0.22, 0.75, 0.14, 0.12,
    ]);
    birdGeo.setAttribute('position', new THREE.BufferAttribute(bVerts, 3));
    birdGeo.computeVertexNormals();
    const birdMat = new THREE.MeshBasicMaterial({ color: 0x1d2d30, side: THREE.DoubleSide });
    const birdCount = 14;
    this.birdInstanced = new THREE.InstancedMesh(birdGeo, birdMat, birdCount);
    this.birdInstanced.frustumCulled = false;
    for (let i = 0; i < birdCount; i++) {
      this.birdData.push({
        x: (Math.random() - 0.5) * 34,
        y: 10.5 + Math.random() * 10,
        z: -18 - Math.random() * 75,
        vx: (i % 2 === 0 ? 1 : -1) * (2.5 + Math.random() * 2.2),
        vy: 0,
        phase: Math.random() * Math.PI * 2,
        scale: 0.85 + Math.random() * 0.65,
      });
    }
    this.group.add(this.birdInstanced);

    // -----------------------------------------------------------------
    // GLOWING PORTAL TORII GATE (Recycles every 500m for next world!)
    // -----------------------------------------------------------------
    const portalTorii = this.cloneTemplate('ToriiGate');
    portalTorii.scale.set(1.25, 1.55, 1.25);
    this.portalToriiGroup.add(portalTorii);
    this.portalGlowMat = new THREE.MeshBasicMaterial({
      color: 0x5be4ff,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const portalVeil = new THREE.Mesh(new THREE.PlaneGeometry(8.8, 7.2), this.portalGlowMat);
    portalVeil.position.set(0, 3.6, 0);
    this.portalToriiGroup.add(portalVeil);

    this.portalRingMat = new THREE.MeshBasicMaterial({
      color: 0xa6f2ff,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const portalRing = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.55, 28), this.portalRingMat);
    portalRing.position.set(0, 3.6, 0.06);
    this.portalToriiGroup.add(portalRing);

    this.portalToriiGroup.position.set(0, 0, -WORLD_BIOME_INTERVAL);
    this.group.add(this.portalToriiGroup);

    // -----------------------------------------------------------------
    // TRAVERSAL SECTIONS: ZIPLINE OVER MISTY GORGE + WALL-RUN
    // (Fake 90-degree turn wall boards removed completely!)
    // -----------------------------------------------------------------
    this.ziplineSection = this.buildZiplineSection();
    this.group.add(this.ziplineSection.group);

    this.wallRunSection = this.buildWallRunSection();
    this.group.add(this.wallRunSection.group);

    // -----------------------------------------------------------------
    // OBSTACLE, COIN, POWERUP, PARTICLE & SPEED-LINE POOLS
    // -----------------------------------------------------------------
    const poolSpec: Array<[Exclude<ObstacleKind, 'bridge_gap' | 'fire_jet'>, string, number]> = [
      ['fallen_log', 'FallenLog', 14],
      ['low_beam', 'BambooBeam', 12],
      ['shoji_gate', 'ShojiGate', 12],
      ['spike_trap', 'SpikeTrap', 12],
      ['snow_boulder', 'SnowBoulder', 8],
    ];
    for (const [kind, tmplName, count] of poolSpec) {
      const arr: THREE.Object3D[] = [];
      for (let i = 0; i < count; i++) {
        const obj = this.cloneTemplate(tmplName);
        obj.visible = false;
        this.group.add(obj);
        arr.push(obj);
      }
      this.obstaclePools.set(kind, arr);
    }

    // Fire Jet obstacle pool (Lava Caves volcanic floor vents with pulsing flame columns)
    const fireJetPool: THREE.Object3D[] = [];
    const ventBaseMat = new THREE.MeshStandardMaterial({ color: 0x2a1d1c, roughness: 0.9 });
    const ventRimMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f });
    const flameOuterMat = new THREE.MeshBasicMaterial({
      color: 0xff5514,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flameCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffe478,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ventBaseGeo = new THREE.CylinderGeometry(0.72, 0.88, 0.24, 8);
    const ventGlowGeo = new THREE.CylinderGeometry(0.54, 0.54, 0.26, 8);
    const flameOuterGeo = new THREE.ConeGeometry(0.56, 2.35, 8);
    flameOuterGeo.translate(0, 1.18, 0);
    const flameCoreGeo = new THREE.ConeGeometry(0.32, 1.75, 7);
    flameCoreGeo.translate(0, 0.88, 0);

    for (let i = 0; i < 10; i++) {
      const jetGrp = new THREE.Group();
      const base = new THREE.Mesh(ventBaseGeo, ventBaseMat);
      base.position.y = 0.12;
      const glow = new THREE.Mesh(ventGlowGeo, ventRimMat);
      glow.position.y = 0.13;
      const flamePivot = new THREE.Group();
      flamePivot.name = 'FlameCone';
      flamePivot.position.y = 0.20;
      const outer = new THREE.Mesh(flameOuterGeo, flameOuterMat);
      const core = new THREE.Mesh(flameCoreGeo, flameCoreMat);
      flamePivot.add(outer, core);
      jetGrp.add(base, glow, flamePivot);
      jetGrp.visible = false;
      this.group.add(jetGrp);
      fireJetPool.push(jetGrp);
    }
    this.obstaclePools.set('fire_jet', fireJetPool);

    for (let i = 0; i < 84; i++) {
      const coinMesh = this.cloneTemplate('JadeCoin');
      coinMesh.visible = false;
      this.group.add(coinMesh);
      this.coinPool.push(coinMesh);
    }

    const puColors: Record<PowerupKind, number> = {
      dragon_dash: 0xff5c33,
      shadow_decoy: 0x9b4dff,
      coin_magnet: 0x2ed593,
    };
    const puGeo = new THREE.OctahedronGeometry(0.46, 0);
    const puRingGeo = new THREE.TorusGeometry(0.62, 0.06, 8, 20);
    for (const kind of ['dragon_dash', 'shadow_decoy', 'coin_magnet'] as PowerupKind[]) {
      for (let i = 0; i < 2; i++) {
        const grp = new THREE.Group();
        const orbMat = new THREE.MeshStandardMaterial({
          color: puColors[kind],
          emissive: puColors[kind],
          emissiveIntensity: 1.5,
          roughness: 0.2,
        });
        const orb = new THREE.Mesh(puGeo, orbMat);
        const ring = new THREE.Mesh(puRingGeo, orbMat);
        grp.add(orb, ring);
        grp.visible = false;
        this.group.add(grp);
        this.powerupPool.push({ kind, mesh: grp });
      }
    }

    const pGeo = new THREE.DodecahedronGeometry(0.14, 0);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const maxParticles = 160;
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, maxParticles);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < maxParticles; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 14,
        life: 0,
        maxLife: 1,
        scale: 0,
        color: new THREE.Color(0xffffff),
      });
      this.dummy.position.set(0, -50, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
      this.particleMesh.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.group.add(this.particleMesh);

    const slGeo = new THREE.BoxGeometry(0.035, 0.035, 2.8);
    const slMat = new THREE.MeshBasicMaterial({
      color: 0xe6f7f2,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    const slCount = 26;
    this.speedLinesMesh = new THREE.InstancedMesh(slGeo, slMat, slCount);
    this.speedLinesMesh.frustumCulled = false;
    for (let i = 0; i < slCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.speedLineData.push({
        x: side * (2.6 + (i % 5) * 0.7),
        y: 0.9 + (i % 6) * 0.65,
        z: -((i / slCount) * 32),
        speed: 1.1 + (i % 4) * 0.25,
      });
      this.dummy.position.set(0, -50, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.speedLinesMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.group.add(this.speedLinesMesh);

    this.reset();
  }

  private buildZiplineSection(): ZiplineSection {
    const grp = new THREE.Group();
    grp.visible = false;

    const span = SEGMENT_LENGTH * 2; // 32m exact = 2 track segments, zero gap mismatch on landing!
    const ropeStartY = 4.55;
    const ropeEndY = 4.25;

    const bambooPoleMat = new THREE.MeshStandardMaterial({
      color: 0x8a6d3f,
      roughness: 0.72,
    });
    const bambooDarkMat = new THREE.MeshStandardMaterial({
      color: 0x5c4628,
      roughness: 0.85,
    });
    const lashingMat = new THREE.MeshStandardMaterial({
      color: 0x2e2115,
      roughness: 0.92,
    });
    const ropeTex = createBraidedRopeTexture();
    const ropeMat = new THREE.MeshStandardMaterial({
      map: ropeTex,
      color: 0xd9be8f,
      roughness: 0.92,
      metalness: 0.0,
    });
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x2ed593,
      emissive: 0x169c65,
      emissiveIntensity: 1.1,
      roughness: 0.4,
    });

    // Build two authentic wooden bamboo towers at entry (z=0) and exit (z=-span)
    const makeTower = (zOff: number, topY: number): THREE.Group => {
      const tGrp = new THREE.Group();
      const towerH = topY + 0.65;
      for (const side of [-1, 1]) {
        const px = side * 3.1;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.20, towerH, 8), bambooPoleMat);
        post.position.set(px, towerH * 0.5, zOff);
        tGrp.add(post);

        const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.12, 3.6, 7), bambooDarkMat);
        brace.position.set(px + side * 0.72, 1.65, zOff);
        brace.rotation.z = side * 0.34;
        tGrp.add(brace);

        for (const ny of [1.2, 2.5, 3.8, topY]) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.045, 6, 12), lashingMat);
          ring.rotation.x = Math.PI / 2;
          ring.position.set(px, ny, zOff);
          tGrp.add(ring);
        }
      }

      const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 6.8, 8), bambooPoleMat);
      topBar.rotation.z = Math.PI / 2;
      topBar.position.set(0, topY + 0.06, zOff);
      tGrp.add(topBar);

      const upperBrace = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 6.6, 7), bambooDarkMat);
      upperBrace.rotation.z = Math.PI / 2;
      upperBrace.position.set(0, topY + 0.48, zOff);
      tGrp.add(upperBrace);

      const anchor = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.42, 8), lashingMat);
      anchor.rotation.z = Math.PI / 2;
      anchor.position.set(0, topY + 0.06, zOff);
      tGrp.add(anchor);

      grp.add(tGrp);
      return tGrp;
    };

    const entryTower = makeTower(0, ropeStartY);
    makeTower(-span, ropeEndY);

    // Single thin braided rope stretched cleanly between the two bamboo towers
    const ropeDx = 0;
    const ropeDy = ropeEndY - ropeStartY;
    const ropeDz = -span;
    const ropeLen = Math.hypot(ropeDx, ropeDy, ropeDz);
    const ropeMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, ropeLen, 8), ropeMat);
    ropeMesh.position.set(0, (ropeStartY + ropeEndY) * 0.5, -span * 0.5);
    ropeMesh.rotation.x = Math.PI / 2 - Math.atan2(ropeDy, span);
    grp.add(ropeMesh);

    // Wooden bamboo launch ramp at gorge entry edge + subtle jade glow strip
    const rampMat = new THREE.MeshStandardMaterial({ color: 0x735634, roughness: 0.85 });
    const launchRamp = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.35, 3.2), rampMat);
    launchRamp.position.set(0, 0.12, 1.6);
    launchRamp.rotation.x = 0.10;
    grp.add(launchRamp);

    const launchGlow = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.08, 0.45), padMat);
    launchGlow.position.set(0, 0.30, 0.25);
    grp.add(launchGlow);

    // Sliding pulley + two-handed wooden T-bar handle that rides along the braided rope
    const handleGroup = new THREE.Group();
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x3a404a, metalness: 0.72, roughness: 0.35 });
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.032, 8, 14), ironMat);
    wheel.rotation.y = Math.PI / 2;
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.20, 0.24), ironMat);
    housing.position.y = -0.04;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.34, 6), ironMat);
    stem.position.y = -0.24;
    const gripBar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.56, 8), bambooPoleMat);
    gripBar.rotation.z = Math.PI / 2;
    gripBar.position.y = -0.40;
    handleGroup.add(wheel, housing, stem, gripBar);
    handleGroup.position.set(0, ropeStartY, -1.5);
    grp.add(handleGroup);

    // -----------------------------------------------------------------
    // DEEP MISTY GORGE + ANIMATED RIVER BELOW (No road or spikes!)
    // -----------------------------------------------------------------
    const gorgeWallMat = new THREE.MeshStandardMaterial({ color: 0x2c383a, roughness: 0.94, flatShading: true });
    const endCliffGeo = new THREE.BoxGeometry(84, 15, 3.4);
    const entryCliff = new THREE.Mesh(endCliffGeo, gorgeWallMat);
    entryCliff.position.set(0, -7.8, 1.7);
    const exitCliff = new THREE.Mesh(endCliffGeo, gorgeWallMat);
    exitCliff.position.set(0, -7.8, -span - 1.7);
    grp.add(entryCliff, exitCliff);

    const sideWallGeo = new THREE.BoxGeometry(16, 18, span + 8);
    const sideWallL = new THREE.Mesh(sideWallGeo, gorgeWallMat);
    sideWallL.position.set(-28, -5.5, -span * 0.5);
    sideWallL.rotation.z = -0.14;
    const sideWallR = new THREE.Mesh(sideWallGeo, gorgeWallMat);
    sideWallR.position.set(28, -5.5, -span * 0.5);
    sideWallR.rotation.z = 0.14;
    grp.add(sideWallL, sideWallR);

    this.gorgeRiverMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.shaderTime,
        uColorA: { value: new THREE.Color(0x165660) },
        uColorB: { value: new THREE.Color(0x6bd4dc) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        varying vec2 vUv;
        void main() {
          float flow = vUv.x * 16.0 - uTime * 1.65;
          float ripple = sin(flow + sin(vUv.y * 12.0 + uTime) * 1.2) * 0.5 + 0.5;
          float foam = smoothstep(0.62, 0.94, ripple);
          float center = 1.0 - abs(vUv.y - 0.5) * 1.4;
          vec3 col = mix(uColorA, uColorB, foam * 0.65 + clamp(center, 0.0, 1.0) * 0.25);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const riverGeo = new THREE.PlaneGeometry(82, span + 4);
    riverGeo.rotateX(-Math.PI / 2);
    const riverMesh = new THREE.Mesh(riverGeo, this.gorgeRiverMat);
    riverMesh.position.set(0, -11.5, -span * 0.5);
    grp.add(riverMesh);

    this.gorgeMistMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.shaderTime,
        uMistColor: { value: new THREE.Color(0xd2eae6) },
      },
      transparent: true,
      depthWrite: false,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uMistColor;
        varying vec2 vUv;
        void main() {
          float w1 = sin(vUv.x * 8.0 + uTime * 0.45) * 0.5 + 0.5;
          float w2 = cos(vUv.y * 6.0 - uTime * 0.32) * 0.5 + 0.5;
          float edgeY = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
          float alpha = (0.18 + w1 * w2 * 0.26) * edgeY;
          gl_FragColor = vec4(uMistColor, alpha);
        }
      `,
    });
    const mistGeo = new THREE.PlaneGeometry(72, span + 2);
    mistGeo.rotateX(-Math.PI / 2);
    const mistLow = new THREE.Mesh(mistGeo, this.gorgeMistMat);
    mistLow.position.set(0, -7.2, -span * 0.5);
    const mistHigh = new THREE.Mesh(mistGeo, this.gorgeMistMat);
    mistHigh.position.set(0, -4.4, -span * 0.5);
    grp.add(mistLow, mistHigh);

    return {
      active: false,
      zStart: -999,
      zEnd: -999 - span,
      span,
      ropeStartY,
      ropeEndY,
      group: grp,
      entryTower,
      handleGroup,
    };
  }

  getZiplineRopeY(z: number): number {
    const zip = this.ziplineSection;
    const t = THREE.MathUtils.clamp((zip.zStart - z) / zip.span, 0, 1);
    return THREE.MathUtils.lerp(zip.ropeStartY, zip.ropeEndY, t);
  }

  updateZiplineHandle(kaiZ: number, attached: boolean): void {
    const zip = this.ziplineSection;
    if (!zip.active) return;
    // Hide entry bamboo tower once Kai passes through it so its crossbar never blocks the camera!
    zip.entryTower.visible = kaiZ > zip.zStart - 1.2;
    if (attached) {
      const localZ = THREE.MathUtils.clamp(kaiZ - zip.zStart, -zip.span + 0.4, -0.4);
      const y = this.getZiplineRopeY(zip.zStart + localZ);
      zip.handleGroup.position.set(0, y, localZ);
    } else {
      zip.handleGroup.position.set(0, zip.ropeStartY, -1.0);
    }
  }

  private buildWallRunSection(): WallRunSection {
    const grp = new THREE.Group();
    grp.visible = false;
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x9c1e2a, roughness: 0.58 });
    attachOcclusionFade(wallMat, this.occUniforms, 'wallrun');
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x2ed593,
      emissive: 0x169c65,
      emissiveIntensity: 1.2,
    });

    const length = 16;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.55, 3.6, length), wallMat);
    panel.position.set(0, 1.8, -length / 2);
    grp.add(panel);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.24, length - 0.6), trimMat);
    stripe.position.set(0, 1.55, -length / 2);
    grp.add(stripe);

    return {
      active: false,
      zStart: -999,
      zEnd: -1015,
      side: 1,
      group: grp,
    };
  }

  private cloneTemplate(name: string): THREE.Object3D {
    const src = this.templates.get(name);
    if (!src) return new THREE.Group();
    const clone = src.clone(true);
    const noShadow =
      name === 'JadeCoin' ||
      name === 'TempleBuilding' ||
      name === 'FortressTower' ||
      name === 'BambooPagoda' ||
      name === 'BambooWaterfallCliff' ||
      name === 'BambooPondRim';
    clone.traverse((c) => {
      if (c instanceof THREE.Mesh) {
        c.castShadow = !noShadow;
        c.receiveShadow = false;
      }
    });
    return clone;
  }

  setGraphicsQuality(quality: GraphicsQuality): void {
    this.bambooScenery.setGraphicsQuality(quality);
    this.leafInstanced.count = quality === 'high' ? this.leafData.length : Math.floor(this.leafData.length * 0.45);
  }

  setOcclusionContext(camPos: THREE.Vector3, kaiPos: THREE.Vector3, enabled: boolean): void {
    this.occUniforms.uOccCamPos.value.copy(camPos);
    this.occUniforms.uOccKaiPos.value.set(kaiPos.x, kaiPos.y + 0.95, kaiPos.z);
    this.occUniforms.uOccEnabled.value = enabled ? 1.0 : 0.0;
  }

  setBiome(biome: WorldBiome): void {
    this.biome = biome;
  }

  getBiome(): WorldBiome {
    return this.biome;
  }

  /** Spawns a zipline cleanly aligned to the next segment boundary ahead of Kai. */
  spawnZiplineAhead(kaiZ: number): void {
    const zStart = Math.floor((kaiZ - 16) / SEGMENT_LENGTH) * SEGMENT_LENGTH;
    this.activateZiplineAt(zStart);
    this.nextZiplineZ = zStart - 192;
  }

  private activateZiplineAt(rawZStart: number): void {
    // Snap zStart to exact 16m segment boundary so the 2 hidden gorge segments align seamlessly with the exit deck!
    const zStart = Math.floor(rawZStart / SEGMENT_LENGTH) * SEGMENT_LENGTH;
    const span = this.ziplineSection.span;
    const zEnd = zStart - span;
    this.ziplineSection.active = true;
    this.ziplineSection.zStart = zStart;
    this.ziplineSection.zEnd = zEnd;
    this.ziplineSection.group.position.set(0, 0, zStart);
    this.ziplineSection.group.visible = true;
    this.ziplineSection.entryTower.visible = true;
    this.ziplineSection.handleGroup.position.set(0, this.ziplineSection.ropeStartY, -1.0);

    for (const seg of this.segments) {
      this.applyZiplineGorgeMaskToSegment(seg);
    }
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];
      if (obs.z <= zStart + 8 && obs.z >= zEnd - 10) {
        obs.active = false;
        obs.mesh.visible = false;
        this.obstacles.splice(i, 1);
      }
    }

    const coinCount = 10;
    for (let i = 0; i < coinCount; i++) {
      const t = (i + 1) / (coinCount + 1);
      const cz = zStart - t * (span - 4) - 2;
      const ropeY = this.getZiplineRopeY(cz);
      this.spawnCoin(0, ropeY - 1.15, cz);
    }
    this.lastSpawnZ = Math.min(this.lastSpawnZ, zEnd - 14);
  }

  private applyZiplineGorgeMaskToSegment(seg: TrackSegment): void {
    const segBiome = getBiomeForDistance(Math.max(0, -seg.zStart));
    const isBambooSeg = segBiome === 'bamboo';
    if (!this.ziplineSection.active) {
      if (seg.isGorgeHidden) {
        seg.isGorgeHidden = false;
        seg.deck.visible = true;
        seg.leftCurb.visible = true;
        seg.rightCurb.visible = true;
        seg.bankL.visible = true;
        seg.bankR.visible = true;
        seg.lanternL.visible = !isBambooSeg;
        seg.lanternR.visible = !isBambooSeg;
        seg.bambooLanternL.visible = isBambooSeg;
        seg.bambooLanternR.visible = isBambooSeg;
      }
      return;
    }

    const segMax = seg.zStart;
    const segMin = seg.zStart - SEGMENT_LENGTH;
    const zipMax = this.ziplineSection.zStart;
    const zipMin = this.ziplineSection.zEnd;

    // Hide only the exact segments strictly inside [zipMin, zipMax] so the exit road begins right at zEnd!
    if (segMin >= zipMin - 0.5 && segMax <= zipMax + 0.5) {
      seg.isGorgeHidden = true;
      seg.hasGap = true;
      seg.deck.visible = false;
      seg.leftCurb.visible = false;
      seg.rightCurb.visible = false;
      seg.bankL.visible = false;
      seg.bankR.visible = false;
      seg.lanternL.visible = false;
      seg.lanternR.visible = false;
      seg.bambooLanternL.visible = false;
      seg.bambooLanternR.visible = false;
      seg.torii.visible = false;
      seg.gapZMax = segMax;
      seg.gapZMin = segMin;
    }
  }

  reset(): void {
    this.biome = 'bamboo';
    this.waterfallModeUniform.value = 0;
    this.currentPortalDistance = WORLD_BIOME_INTERVAL;
    this.portalToriiGroup.position.set(0, 0, -WORLD_BIOME_INTERVAL);
    this.portalGlowMat.color.setHex(0x5be4ff);
    this.portalRingMat.color.setHex(0xa6f2ff);

    this.bambooScenery.setVisible(true);
    this.bambooScenery.resetPositions(0);
    this.bushInstanced.visible = false;
    this.mountainInstanced.visible = false;
    this.pineInstanced.visible = false;
    this.cliffInstanced.visible = false;
    this.lavaRiversGroup.visible = false;
    this.rooftopInstanced.visible = false;
    this.villageLanternInstanced.visible = false;
    this.leafInstanced.visible = true;
    this.snowInstanced.visible = false;
    this.frostFogInstanced.visible = false;
    this.emberInstanced.visible = false;
    this.birdInstanced.visible = true;

    this.deckMat.color.setHex(0xffffff);
    this.deckMat.roughness = 0.82;
    this.bankMat.color.setHex(0x244032);
    this.curbMat.color.setHex(0x3b4744);
    this.curbMat.emissive.setHex(0x000000);
    this.curbMat.emissiveIntensity = 0;
    this.bushMat.color.setHex(0xb8d4e6);
    this.mountainMat.color.setHex(0x4b6e6c);

    for (const obs of this.obstacles) {
      obs.active = false;
      obs.mesh.visible = false;
    }
    this.obstacles.length = 0;

    for (const c of this.coins) {
      c.active = false;
      c.mesh.visible = false;
    }
    this.coins.length = 0;

    for (const pu of this.powerups) {
      pu.active = false;
      pu.mesh.visible = false;
    }
    this.powerups.length = 0;

    for (const p of this.particles) {
      p.active = false;
    }

    this.ziplineSection.active = false;
    this.ziplineSection.group.visible = false;
    this.wallRunSection.active = false;
    this.wallRunSection.group.visible = false;

    this.segmentCounter = 0;
    for (let i = 0; i < this.segments.length; i++) {
      const zStart = 16 - i * SEGMENT_LENGTH;
      this.configureSegment(this.segments[i], zStart, false);
      const showTorii = i === 1 || i === 7;
      this.segments[i].toriiShouldShow = showTorii;
      this.segments[i].torii.visible = showTorii;
    }

    const span = SEGMENT_LENGTH * SEGMENT_COUNT;
    const resetInstanced = (arr: number[], base: THREE.Matrix4[], mesh: THREE.InstancedMesh, extraSpan = 0) => {
      for (let i = 0; i < arr.length; i++) {
        arr[i] = 16 - (i / arr.length) * (span + extraSpan);
        base[i].elements[14] = arr[i];
        mesh.setMatrixAt(i, base[i]);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };
    resetInstanced(this.bushZOffsets, this.bushBaseMatrices, this.bushInstanced);
    resetInstanced(this.pineZOffsets, this.pineBaseMatrices, this.pineInstanced);
    resetInstanced(this.cliffZOffsets, this.cliffBaseMatrices, this.cliffInstanced);
    resetInstanced(this.rooftopZOffsets, this.rooftopBaseMatrices, this.rooftopInstanced);
    resetInstanced(this.villageLanternZOffsets, this.villageLanternBaseMatrices, this.villageLanternInstanced);
    resetInstanced(this.mountainZOffsets, this.mountainBaseMatrices, this.mountainInstanced, 60);

    this.lastSpawnZ = -28;
    this.nextWallRunZ = -82;
    this.nextZiplineZ = -145;
    this.nextPowerupZ = -62;

    for (let k = 0; k < 7; k++) {
      this.spawnNextPattern(16);
    }
  }

  /** Re-centers recycled segments & scenery around kaiZ after a debug warp (setDistance). */
  warpToDistance(meters: number): void {
    const kaiZ = -Math.max(0, meters);
    this.biome = getBiomeForDistance(meters);
    this.ziplineSection.active = false;
    this.ziplineSection.group.visible = false;
    this.wallRunSection.active = false;
    this.wallRunSection.group.visible = false;

    for (const obs of this.obstacles) {
      obs.active = false;
      obs.mesh.visible = false;
    }
    this.obstacles.length = 0;
    for (const c of this.coins) {
      c.active = false;
      c.mesh.visible = false;
    }
    this.coins.length = 0;

    for (let i = 0; i < this.segments.length; i++) {
      const zStart = kaiZ + 16 - i * SEGMENT_LENGTH;
      this.configureSegment(this.segments[i], zStart, false);
    }

    this.bambooScenery.resetPositions(kaiZ);

    const span = SEGMENT_LENGTH * SEGMENT_COUNT;
    const repositionInstanced = (arr: number[], base: THREE.Matrix4[], mesh: THREE.InstancedMesh, extraSpan = 0) => {
      for (let i = 0; i < arr.length; i++) {
        arr[i] = kaiZ + 16 - (i / arr.length) * (span + extraSpan);
        base[i].elements[14] = arr[i];
        mesh.setMatrixAt(i, base[i]);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };
    repositionInstanced(this.bushZOffsets, this.bushBaseMatrices, this.bushInstanced);
    repositionInstanced(this.pineZOffsets, this.pineBaseMatrices, this.pineInstanced);
    repositionInstanced(this.cliffZOffsets, this.cliffBaseMatrices, this.cliffInstanced);
    repositionInstanced(this.rooftopZOffsets, this.rooftopBaseMatrices, this.rooftopInstanced);
    repositionInstanced(this.villageLanternZOffsets, this.villageLanternBaseMatrices, this.villageLanternInstanced);
    repositionInstanced(this.mountainZOffsets, this.mountainBaseMatrices, this.mountainInstanced, 60);

    this.lastSpawnZ = kaiZ - 20;
    this.nextWallRunZ = kaiZ - 75;
    this.nextZiplineZ = kaiZ - 140;
    this.nextPowerupZ = kaiZ - 55;
    for (let k = 0; k < 5; k++) {
      this.spawnNextPattern(18);
    }
  }

  private configureSegment(seg: TrackSegment, zStart: number, allowGap: boolean): void {
    this.segmentCounter++;
    seg.zStart = zStart;
    seg.isGorgeHidden = false;
    seg.group.position.set(0, 0, zStart);
    seg.deck.visible = true;
    seg.leftCurb.visible = true;
    seg.rightCurb.visible = true;
    seg.bankL.visible = true;
    seg.bankR.visible = true;

    const segDist = Math.max(0, -zStart);
    const segBiome = getBiomeForDistance(segDist);
    const isBambooSeg = segBiome === 'bamboo';

    // Swap PBR stone/ground/curb materials for Bamboo Temple vs other 3 worlds
    seg.deck.material = isBambooSeg ? this.bambooScenery.deckMat : this.deckMat;
    seg.bankL.material = isBambooSeg ? this.bambooScenery.bankMat : this.bankMat;
    seg.bankR.material = isBambooSeg ? this.bambooScenery.bankMat : this.bankMat;
    seg.leftCurb.material = isBambooSeg ? this.bambooScenery.curbMat : this.curbMat;
    seg.rightCurb.material = isBambooSeg ? this.bambooScenery.curbMat : this.curbMat;

    seg.lanternL.visible = !isBambooSeg;
    seg.lanternR.visible = !isBambooSeg;
    seg.bambooLanternL.visible = isBambooSeg;
    seg.bambooLanternR.visible = isBambooSeg;

    const distToNearestPortal = Math.abs((segDist % WORLD_BIOME_INTERVAL) - WORLD_BIOME_INTERVAL);
    const nearPortal = distToNearestPortal < 24 || (segDist % WORLD_BIOME_INTERVAL) < 24;

    seg.toriiShouldShow = this.segmentCounter % 6 === 0 && !nearPortal && segBiome !== 'lava';
    seg.torii.visible = seg.toriiShouldShow;

    const themes: SectionTheme[] = [
      'shrine_grove',
      'waterfall_gorge',
      'statue_courtyard',
      'pagoda_terrace',
      'bridge_stream',
    ];
    seg.theme = themes[(this.segmentCounter + (this.segmentCounter >> 2)) % themes.length];
    const flipSide = this.segmentCounter % 2 === 0;

    // Reset all pooled landmarks
    seg.pagodaL.visible = false;
    seg.pagodaR.visible = false;
    seg.fortressL.visible = false;
    seg.fortressR.visible = false;
    seg.statueL.visible = false;
    seg.statueR.visible = false;
    seg.bridgeL.visible = false;
    seg.bridgeR.visible = false;
    seg.waterfallL.visible = false;
    seg.waterfallR.visible = false;

    seg.bPagodaL.visible = false;
    seg.bPagodaR.visible = false;
    seg.bBgPagodaL.visible = false;
    seg.bBgPagodaR.visible = false;
    seg.bShrineL.visible = false;
    seg.bShrineR.visible = false;
    seg.bStatueL.visible = false;
    seg.bStatueR.visible = false;
    seg.bBridgeL.visible = false;
    seg.bBridgeR.visible = false;
    seg.bWaterfallL.visible = false;
    seg.bWaterfallR.visible = false;
    seg.bPondL.visible = false;
    seg.bPondR.visible = false;

    if (segBiome === 'lava') {
      // Volcanic cavern walls & lava falls
      seg.waterfallL.visible = flipSide;
      seg.waterfallR.visible = !flipSide;
      seg.statueL.visible = !flipSide;
      seg.statueR.visible = flipSide;
    } else if (segBiome === 'moonlit') {
      // Moonlit Japanese village rooftops & pagodas
      seg.pagodaL.visible = flipSide;
      seg.pagodaR.visible = !flipSide;
      if (this.segmentCounter % 3 === 0) {
        seg.bridgeL.visible = !flipSide;
        seg.bridgeR.visible = flipSide;
      }
    } else if (segBiome === 'frozen') {
      if (seg.theme === 'pagoda_terrace' || seg.theme === 'shrine_grove') {
        if (flipSide) seg.fortressL.visible = true;
        else seg.fortressR.visible = true;
        seg.statueL.visible = !flipSide;
        seg.statueR.visible = flipSide;
      } else {
        seg.waterfallL.visible = flipSide;
        seg.waterfallR.visible = !flipSide;
        seg.fortressR.visible = true;
      }
    } else {
      // Bamboo Temple: 7 distinct randomized road & scenery sections with multi-depth staging
      const bSec = this.bambooScenery.nextRandomSection();
      const mirror = Math.random() < 0.5;
      if (bSec === 'dense_bamboo_grove') {
        seg.bBgPagodaL.visible = mirror;
        seg.bBgPagodaR.visible = !mirror;
        seg.bStatueL.visible = !mirror;
      } else if (bSec === 'waterfall_pond_gorge') {
        seg.bWaterfallL.visible = mirror;
        seg.bWaterfallR.visible = !mirror;
        seg.bPondL.visible = mirror;
        seg.bPondR.visible = !mirror;
        seg.bBridgeL.visible = !mirror;
        seg.bBridgeR.visible = mirror;
        seg.bBgPagodaL.visible = !mirror;
        seg.bBgPagodaR.visible = mirror;
      } else if (bSec === 'grand_pagoda_terrace') {
        seg.bPagodaL.visible = mirror;
        seg.bPagodaR.visible = !mirror;
        seg.bShrineL.visible = !mirror;
        seg.bShrineR.visible = mirror;
        seg.bStatueL.visible = mirror;
        seg.bStatueR.visible = !mirror;
        seg.bBgPagodaL.visible = !mirror;
        seg.bBgPagodaR.visible = mirror;
      } else if (bSec === 'arched_bridge_stream') {
        seg.bPondL.visible = true;
        seg.bPondR.visible = true;
        seg.bBridgeL.visible = true;
        seg.bBridgeR.visible = true;
        seg.bWaterfallL.visible = !mirror;
        seg.bWaterfallR.visible = mirror;
      } else if (bSec === 'guardian_shrine_avenue') {
        seg.bStatueL.visible = true;
        seg.bStatueR.visible = true;
        seg.bShrineL.visible = mirror;
        seg.bShrineR.visible = !mirror;
        seg.bPagodaL.visible = !mirror;
        seg.bPagodaR.visible = mirror;
      } else if (bSec === 'misty_tea_pavilion') {
        seg.bShrineL.visible = true;
        seg.bShrineR.visible = true;
        seg.bPondL.visible = mirror;
        seg.bPondR.visible = !mirror;
        seg.bBgPagodaL.visible = true;
      } else {
        // sunken_moss_ruins
        seg.bStatueL.visible = mirror;
        seg.bStatueR.visible = !mirror;
        seg.bWaterfallL.visible = !mirror;
        seg.bWaterfallR.visible = mirror;
        seg.bPondL.visible = !mirror;
        seg.bPondR.visible = mirror;
        seg.bBgPagodaR.visible = mirror;
        seg.bBgPagodaL.visible = !mirror;
      }
    }

    // Check if segment sits strictly inside the active zipline gorge
    const overlapsZipline =
      this.ziplineSection.active &&
      zStart - SEGMENT_LENGTH >= this.ziplineSection.zEnd - 0.5 &&
      zStart <= this.ziplineSection.zStart + 0.5;

    if (overlapsZipline) {
      this.applyZiplineGorgeMaskToSegment(seg);
    } else if (allowGap && !nearPortal) {
      seg.deck.visible = true;
      seg.hasGap = true;
      seg.deck.scale.z = 0.68;
      seg.deck.position.z = -SEGMENT_LENGTH * 0.34;
      seg.gapZMax = zStart - SEGMENT_LENGTH * 0.68;
      seg.gapZMin = zStart - SEGMENT_LENGTH;
    } else {
      seg.deck.visible = true;
      seg.hasGap = false;
      seg.deck.scale.z = 1.0;
      seg.deck.position.z = -SEGMENT_LENGTH * 0.5;
      seg.gapZMin = 1e9;
      seg.gapZMax = -1e9;
    }
  }

  isOverGap(z: number): boolean {
    if (this.ziplineSection.active && z <= this.ziplineSection.zStart - 0.5 && z >= this.ziplineSection.zEnd + 1.5) {
      return true;
    }
    for (const seg of this.segments) {
      if (seg.hasGap && z <= seg.gapZMax - 0.35 && z >= seg.gapZMin + 0.35) {
        return true;
      }
    }
    return false;
  }

  private updateBiomeVisuals(dt: number, kaiZ: number): void {
    const rate = Math.min(1, dt * 2.4);

    // Visibility toggles per world (reusing pooled instanced meshes)
    const isBamboo = this.biome === 'bamboo';
    const isFrozen = this.biome === 'frozen';
    const isLava = this.biome === 'lava';
    const isMoonlit = this.biome === 'moonlit';

    this.bambooScenery.setVisible(isBamboo);
    this.bushInstanced.visible = isFrozen;
    this.mountainInstanced.visible = !isBamboo;
    this.pineInstanced.visible = isFrozen;
    this.cliffInstanced.visible = isFrozen || isLava;
    this.lavaRiversGroup.visible = isLava;
    this.rooftopInstanced.visible = isMoonlit;
    this.villageLanternInstanced.visible = isMoonlit;

    this.leafInstanced.visible = isBamboo;
    this.snowInstanced.visible = isFrozen;
    this.frostFogInstanced.visible = isFrozen;
    this.emberInstanced.visible = isLava || isMoonlit;
    this.birdInstanced.visible = isBamboo || isMoonlit;

    // Position lava rivers alongside Kai so they stretch endlessly with only 2 meshes
    if (isLava) {
      this.lavaRiversGroup.position.z = kaiZ;
    }

    // Target surface palettes for each world
    let deckHex = 0xffffff;
    let deckRough = 0.82;
    let bankHex = 0x244032;
    let curbHex = 0x3b4744;
    let curbEmissive = 0x000000;
    let curbEmissiveInt = 0.0;
    let bushHex = 0xb8d4e6;
    let mtnHex = 0x4b6e6c;
    let cliffHex = 0x8fb4cc;
    let wfMode = 0.0;
    let riverA = 0x165660;
    let riverB = 0x6bd4dc;
    let mistHex = 0xd2eae6;

    if (isFrozen) {
      deckHex = 0xa8dcf8;
      deckRough = 0.26;
      bankHex = 0xcde0ee;
      curbHex = 0x6d8aa0;
      bushHex = 0xb8d4e6;
      mtnHex = 0x88adc4;
      cliffHex = 0x9fc2d8;
      wfMode = 1.0;
      riverA = 0x2b6d94;
      riverB = 0xb8e6ff;
      mistHex = 0xd6ecfa;
    } else if (isLava) {
      deckHex = 0x42383a;
      deckRough = 0.90;
      bankHex = 0x211210;
      curbHex = 0x3a1f1c;
      curbEmissive = 0xff4512;
      curbEmissiveInt = 0.55;
      mtnHex = 0x331918;
      cliffHex = 0x2f1e1e;
      wfMode = 2.0;
      riverA = 0x8a1a04;
      riverB = 0xff9a24;
      mistHex = 0xff6b33;
      this.emberMat.color.setHex(0xff7b24);
    } else if (isMoonlit) {
      deckHex = 0x5c6a84;
      deckRough = 0.58;
      bankHex = 0x182034;
      curbHex = 0x3a2f2a;
      curbEmissive = 0x4a351c;
      curbEmissiveInt = 0.25;
      mtnHex = 0x1e2c4a;
      wfMode = 0.0;
      riverA = 0x132245;
      riverB = 0x6c8fd4;
      mistHex = 0x8aa2d6;
      this.emberMat.color.setHex(0xffe082);
    }

    this.deckMat.color.lerp(this.tmpColorA.setHex(deckHex), rate);
    this.deckMat.roughness = THREE.MathUtils.lerp(this.deckMat.roughness, deckRough, rate);
    this.bankMat.color.lerp(this.tmpColorA.setHex(bankHex), rate);
    this.curbMat.color.lerp(this.tmpColorA.setHex(curbHex), rate);
    this.curbMat.emissive.lerp(this.tmpColorA.setHex(curbEmissive), rate);
    this.curbMat.emissiveIntensity = THREE.MathUtils.lerp(this.curbMat.emissiveIntensity, curbEmissiveInt, rate);
    this.bushMat.color.lerp(this.tmpColorA.setHex(bushHex), rate);
    this.mountainMat.color.lerp(this.tmpColorA.setHex(mtnHex), rate);
    this.cliffInstMat.color.lerp(this.tmpColorA.setHex(cliffHex), rate);
    this.cliffRockMat.color.lerp(this.tmpColorA.setHex(isLava ? 0x2b1b1b : isFrozen ? 0x5a788c : 0x394642), rate);
    this.waterfallModeUniform.value = THREE.MathUtils.lerp(this.waterfallModeUniform.value, wfMode, rate);

    (this.gorgeRiverMat.uniforms.uColorA.value as THREE.Color).lerp(this.tmpColorA.setHex(riverA), rate);
    (this.gorgeRiverMat.uniforms.uColorB.value as THREE.Color).lerp(this.tmpColorB.setHex(riverB), rate);
    (this.gorgeMistMat.uniforms.uMistColor.value as THREE.Color).lerp(this.tmpColorA.setHex(mistHex), rate);

    // Update next 500m Portal Torii Gate position & color
    const currentDist = Math.max(0, -kaiZ);
    const nextPortalDist = (Math.floor(currentDist / WORLD_BIOME_INTERVAL) + 1) * WORLD_BIOME_INTERVAL;
    if (nextPortalDist !== this.currentPortalDistance) {
      this.currentPortalDistance = nextPortalDist;
      this.portalToriiGroup.position.set(0, 0, -nextPortalDist);
      const upcomingBiome = getBiomeForDistance(nextPortalDist);
      const portalColors: Record<WorldBiome, [number, number]> = {
        bamboo: [0x2ed593, 0x9bffd6],
        frozen: [0x5be4ff, 0xc2f5ff],
        lava: [0xff5a1f, 0xffc166],
        moonlit: [0x88a4ff, 0xd8e4ff],
      };
      const [veilCol, ringCol] = portalColors[upcomingBiome];
      this.portalGlowMat.color.setHex(veilCol);
      this.portalRingMat.color.setHex(ringCol);
    }
    this.portalGlowMat.opacity = 0.28 + Math.sin(this.elapsed * 4.2) * 0.12;
    this.portalToriiGroup.visible = Math.abs(kaiZ - -this.currentPortalDistance) < 165 && kaiZ > -this.currentPortalDistance - 0.5;
  }

  update(dt: number, kaiZ: number, speed: number, isPlaying: boolean): void {
    this.elapsed += dt;
    this.shaderTime.value = this.elapsed;

    this.updateBiomeVisuals(dt, kaiZ);

    // Recycle track segments that passed behind Kai
    let minZStart = Infinity;
    for (const seg of this.segments) {
      if (seg.zStart < minZStart) minZStart = seg.zStart;
    }
    for (const seg of this.segments) {
      const toriiWorldZ = seg.zStart - SEGMENT_LENGTH * 0.5;
      if (isPlaying && seg.toriiShouldShow && !seg.isGorgeHidden) {
        seg.torii.visible = toriiWorldZ < kaiZ + 0.35;
      }

      if (seg.zStart - SEGMENT_LENGTH > kaiZ + 18) {
        const nextZ = minZStart - SEGMENT_LENGTH;
        const nearSpecial =
          (this.wallRunSection.active && Math.abs(nextZ - this.wallRunSection.zStart) < 24) ||
          (this.ziplineSection.active && nextZ - SEGMENT_LENGTH < this.ziplineSection.zStart + 16 && nextZ > this.ziplineSection.zEnd - 16);
        const canGap = isPlaying && !nearSpecial && -nextZ > 95 && this.segmentCounter % 6 === 0;
        this.configureSegment(seg, nextZ, canGap);
        if (canGap && !seg.isGorgeHidden) {
          const lane = ([-1, 0, 1] as LaneIndex[])[this.segmentCounter % 3];
          this.spawnCoinArc(lane, seg.gapZMax + 1.2, seg.gapZMin - 1.2, 5, 2.2);
          this.lastSpawnZ = Math.min(this.lastSpawnZ, seg.gapZMin - 9);
        }
        minZStart = nextZ;
      }
    }

    // Recycle Bamboo Temple instanced scenery smoothly
    this.bambooScenery.recycle(kaiZ);

    // Recycle instanced scenery for other worlds smoothly
    const totalSpan = SEGMENT_LENGTH * SEGMENT_COUNT;
    const recycleInstanced = (arr: number[], base: THREE.Matrix4[], mesh: THREE.InstancedMesh, extraSpan = 0) => {
      if (!mesh.visible) return;
      let dirty = false;
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] > kaiZ + 18) {
          arr[i] -= totalSpan + extraSpan;
          base[i].elements[14] = arr[i];
          mesh.setMatrixAt(i, base[i]);
          dirty = true;
        }
      }
      if (dirty) mesh.instanceMatrix.needsUpdate = true;
    };
    recycleInstanced(this.bushZOffsets, this.bushBaseMatrices, this.bushInstanced);
    recycleInstanced(this.pineZOffsets, this.pineBaseMatrices, this.pineInstanced);
    recycleInstanced(this.cliffZOffsets, this.cliffBaseMatrices, this.cliffInstanced);
    recycleInstanced(this.rooftopZOffsets, this.rooftopBaseMatrices, this.rooftopInstanced);
    recycleInstanced(this.villageLanternZOffsets, this.villageLanternBaseMatrices, this.villageLanternInstanced);
    recycleInstanced(this.mountainZOffsets, this.mountainBaseMatrices, this.mountainInstanced, 60);

    // Update drifting bamboo leaves
    if (this.leafInstanced.visible) {
      for (let i = 0; i < this.leafData.length; i++) {
        const l = this.leafData[i];
        l.x += (l.vx + Math.sin(this.elapsed * 2.1 + l.phase) * 0.9) * dt;
        l.y += l.vy * dt;
        if (l.y < 0.2 || l.z > kaiZ + 8) {
          l.x = (Math.random() - 0.5) * 22;
          l.y = 6.5 + Math.random() * 5.5;
          l.z = kaiZ - 8 - Math.random() * 48;
        }
        this.dummy.position.set(l.x, l.y, l.z);
        this.dummy.rotation.set(this.elapsed * 2.5 + l.phase, this.elapsed * 1.9, l.phase);
        this.dummy.scale.setScalar(l.scale);
        this.dummy.updateMatrix();
        this.leafInstanced.setMatrixAt(i, this.dummy.matrix);
      }
      this.leafInstanced.instanceMatrix.needsUpdate = true;
    }

    // Update falling snow in Frozen Fortress
    if (this.snowInstanced.visible) {
      for (let i = 0; i < this.snowData.length; i++) {
        const s = this.snowData[i];
        s.x += (s.vx + Math.sin(this.elapsed * 1.8 + s.phase) * 0.6) * dt;
        s.y += s.vy * dt;
        if (s.y < 0.1 || s.z > kaiZ + 6) {
          s.x = (Math.random() - 0.5) * 24;
          s.y = 6.0 + Math.random() * 7.0;
          s.z = kaiZ - 4 - Math.random() * 44;
        }
        this.dummy.position.set(s.x, s.y, s.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.setScalar(s.scale);
        this.dummy.updateMatrix();
        this.snowInstanced.setMatrixAt(i, this.dummy.matrix);
      }
      this.snowInstanced.instanceMatrix.needsUpdate = true;
    }

    // Update drifting low-ground frost fog wisps in Frozen Fortress
    if (this.frostFogInstanced.visible) {
      for (let i = 0; i < this.frostFogData.length; i++) {
        const f = this.frostFogData[i];
        f.x += f.vx * dt;
        if (f.x > 11) f.x = -11;
        if (f.x < -11) f.x = 11;
        if (f.z > kaiZ + 8) {
          f.x = (Math.random() - 0.5) * 16;
          f.y = 0.25 + Math.random() * 1.1;
          f.z = kaiZ - 12 - Math.random() * 48;
        }
        const driftY = f.y + Math.sin(this.elapsed * 1.1 + f.phase) * 0.14;
        this.dummy.position.set(f.x, driftY, f.z);
        this.dummy.rotation.set(0, 0, Math.sin(this.elapsed * 0.6 + f.phase) * 0.08);
        this.dummy.scale.set(f.scale, f.scale, 1);
        this.dummy.updateMatrix();
        this.frostFogInstanced.setMatrixAt(i, this.dummy.matrix);
      }
      this.frostFogInstanced.instanceMatrix.needsUpdate = true;
    }

    // Update rising volcanic embers (Lava Caves) or drifting fireflies (Moonlit Village)
    if (this.emberInstanced.visible) {
      const isLava = this.biome === 'lava';
      for (let i = 0; i < this.emberData.length; i++) {
        const e = this.emberData[i];
        e.x += (e.vx + Math.sin(this.elapsed * 2.6 + e.phase) * 1.1) * dt;
        e.y += (isLava ? e.vy : Math.sin(this.elapsed * 1.8 + e.phase) * 0.45) * dt;
        if (e.y > 10.5 || e.y < 0.3 || e.z > kaiZ + 6) {
          e.x = (Math.random() - 0.5) * 22;
          e.y = isLava ? 0.2 + Math.random() * 1.6 : 1.0 + Math.random() * 5.5;
          e.z = kaiZ - 4 - Math.random() * 48;
        }
        this.dummy.position.set(e.x, e.y, e.z);
        this.dummy.rotation.set(this.elapsed * 2.0, e.phase, 0);
        this.dummy.scale.setScalar(e.scale * (0.75 + Math.sin(this.elapsed * 6.0 + e.phase) * 0.25));
        this.dummy.updateMatrix();
        this.emberInstanced.setMatrixAt(i, this.dummy.matrix);
      }
      this.emberInstanced.instanceMatrix.needsUpdate = true;
    }

    // Update soaring birds
    if (this.birdInstanced.visible) {
      for (let i = 0; i < this.birdData.length; i++) {
        const b = this.birdData[i];
        b.x += b.vx * dt;
        if (b.x > 30) b.x = -30;
        if (b.x < -30) b.x = 30;
        if (b.z > kaiZ + 12) b.z = kaiZ - 55 - Math.random() * 45;
        const flap = Math.sin(this.elapsed * 7.5 + b.phase) * 0.35;
        this.dummy.position.set(b.x, b.y + Math.sin(this.elapsed * 1.6 + b.phase) * 0.5, b.z);
        this.dummy.rotation.set(0, b.vx > 0 ? -Math.PI * 0.42 : Math.PI * 0.42, flap);
        this.dummy.scale.set(b.scale, b.scale * (0.7 + Math.abs(flap)), b.scale);
        this.dummy.updateMatrix();
        this.birdInstanced.setMatrixAt(i, this.dummy.matrix);
      }
      this.birdInstanced.instanceMatrix.needsUpdate = true;
    }

    if (isPlaying) {
      this.updateSpecialSections(kaiZ);
    }

    while (this.lastSpawnZ > kaiZ - 125) {
      this.spawnNextPattern(speed);
    }

    // Update obstacles
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];
      if (!obs.active || obs.z > kaiZ + (isPlaying ? 0.55 : 10)) {
        obs.active = false;
        obs.mesh.visible = false;
        this.obstacles.splice(i, 1);
        continue;
      }
      if (obs.kind === 'spike_trap' && obs.spikeBlades) {
        const dist = kaiZ - obs.z;
        const targetRise = dist < 24 ? 1.0 : 0.12;
        obs.spikeProgress = THREE.MathUtils.lerp(obs.spikeProgress, targetRise, Math.min(1, dt * 8));
        obs.spikeBlades.position.y = -0.58 + obs.spikeProgress * 0.68;
      } else if (obs.kind === 'snow_boulder' && isPlaying) {
        const rollSpd = obs.rollSpeed ?? 6.5;
        obs.z += rollSpd * dt;
        obs.mesh.position.z = obs.z;
        obs.mesh.rotation.x += rollSpd * dt * 1.15;
      } else if (obs.kind === 'fire_jet' && obs.flameCone) {
        const pulse = 0.72 + Math.sin(this.elapsed * 8.5 + (obs.flamePhase ?? 0)) * 0.28;
        obs.flameCone.scale.set(0.9 + pulse * 0.18, pulse * 1.12, 0.9 + pulse * 0.18);
        obs.flameCone.rotation.y += dt * 4.5;
      }
    }

    // Spin coins & recycle
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      if (!c.active || c.z > kaiZ + 4) {
        c.active = false;
        c.mesh.visible = false;
        this.coins.splice(i, 1);
        continue;
      }
      c.mesh.rotation.y += dt * 3.4;
      c.mesh.position.y = c.y + Math.sin(this.elapsed * 4.5 + c.z * 0.4) * 0.08;
    }

    // Spin powerups & recycle
    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const pu = this.powerups[i];
      if (!pu.active || pu.z > kaiZ + 4) {
        pu.active = false;
        pu.mesh.visible = false;
        this.powerups.splice(i, 1);
        continue;
      }
      pu.mesh.rotation.y += dt * 2.8;
      pu.mesh.rotation.x = Math.sin(this.elapsed * 3.2) * 0.25;
      pu.mesh.position.y = pu.y + Math.sin(this.elapsed * 4.0) * 0.14;
    }

    // Update VFX particles
    let pDirty = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      pDirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.dummy.position.set(0, -50, 0);
        this.dummy.scale.setScalar(0.001);
        this.dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y = Math.max(-10, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const ratio = p.life / p.maxLife;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.life * 6, p.life * 4, 0);
      this.dummy.scale.setScalar(p.scale * ratio);
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (pDirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }

    // Dynamic 3D speed lines
    const speedIntensity = isPlaying ? THREE.MathUtils.clamp((speed - 19) / 11, 0, 1) : 0;
    const slMat = this.speedLinesMesh.material as THREE.MeshBasicMaterial;
    slMat.opacity = speedIntensity * 0.34;
    if (speedIntensity > 0.02) {
      for (let i = 0; i < this.speedLineData.length; i++) {
        const s = this.speedLineData[i];
        s.z += speed * s.speed * dt;
        if (s.z > 6) s.z -= 34;
        this.dummy.position.set(s.x, s.y, kaiZ + s.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, 1, 0.7 + speedIntensity * 1.1);
        this.dummy.updateMatrix();
        this.speedLinesMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.speedLinesMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private updateSpecialSections(kaiZ: number): void {
    // 1. Zipline over Deep Misty Gorge
    if (this.ziplineSection.active && kaiZ < this.ziplineSection.zEnd - 14) {
      this.ziplineSection.active = false;
      this.ziplineSection.group.visible = false;
    }
    if (!this.ziplineSection.active && kaiZ - 95 <= this.nextZiplineZ) {
      const zStart = this.nextZiplineZ;
      this.nextZiplineZ -= 180 + Math.floor(Math.random() * 55);
      // Avoid overlapping a 500m portal gate
      const mod = Math.abs(zStart) % WORLD_BIOME_INTERVAL;
      if (mod > 55 && mod < WORLD_BIOME_INTERVAL - 55) {
        this.activateZiplineAt(zStart);
      }
    }

    // 2. Short Wall-Run
    if (this.wallRunSection.active && kaiZ < this.wallRunSection.zEnd - 10) {
      this.wallRunSection.active = false;
      this.wallRunSection.group.visible = false;
    }
    if (!this.wallRunSection.active && kaiZ - 90 <= this.nextWallRunZ) {
      const zStart = this.nextWallRunZ;
      const zEnd = zStart - 16;
      this.nextWallRunZ -= 145 + Math.floor(Math.random() * 45);
      const overlapsZip =
        this.ziplineSection.active &&
        zStart > this.ziplineSection.zEnd - 16 &&
        zEnd < this.ziplineSection.zStart + 16;
      if (!overlapsZip) {
        const side: -1 | 1 = Math.random() < 0.5 ? -1 : 1;
        this.wallRunSection.active = true;
        this.wallRunSection.zStart = zStart;
        this.wallRunSection.zEnd = zEnd;
        this.wallRunSection.side = side;
        this.wallRunSection.group.position.set(side * (TRACK_WIDTH * 0.5 - 0.15), 0, zStart);
        this.wallRunSection.group.visible = true;
        this.spawnCoinLine(side, zStart - 2.2, 6, 2.2, 1.55);
        this.lastSpawnZ = Math.min(this.lastSpawnZ, zEnd - 10);
      }
    }

    // 3. Power-up orbs
    if (kaiZ - 85 <= this.nextPowerupZ) {
      const z = this.nextPowerupZ;
      this.nextPowerupZ -= 95 + Math.floor(Math.random() * 55);
      const kinds: PowerupKind[] = ['dragon_dash', 'shadow_decoy', 'coin_magnet'];
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      const lane = ([-1, 0, 1] as LaneIndex[])[Math.floor(Math.random() * 3)];
      this.spawnPowerup(kind, lane, z);
    }
  }

  private spawnPowerup(kind: PowerupKind, lane: LaneIndex, z: number): void {
    if (this.isOverGap(z)) return;
    for (const entry of this.powerupPool) {
      if (entry.kind === kind && !entry.mesh.visible) {
        entry.mesh.visible = true;
        const x = LANE_X[lane];
        const y = 1.15;
        entry.mesh.position.set(x, y, z);
        this.powerups.push({ active: true, kind, lane, x, y, z, mesh: entry.mesh });
        return;
      }
    }
  }

  private acquireObstacleMesh(kind: Exclude<ObstacleKind, 'bridge_gap'>): THREE.Object3D | null {
    const pool = this.obstaclePools.get(kind);
    if (!pool) return null;
    for (const obj of pool) {
      if (!obj.visible) {
        obj.visible = true;
        return obj;
      }
    }
    return null;
  }

  private spawnObstacle(kind: Exclude<ObstacleKind, 'bridge_gap'>, lane: LaneIndex, z: number): void {
    if (this.isOverGap(z)) return;
    const mesh = this.acquireObstacleMesh(kind);
    if (!mesh) return;
    mesh.position.set(LANE_X[lane], 0, z);
    mesh.rotation.set(0, 0, 0);
    mesh.scale.setScalar(1);

    let width = 1.9;
    let height = 0.85;
    let spikeBlades: THREE.Object3D | undefined;
    let flameCone: THREE.Object3D | undefined;
    let flamePhase: number | undefined;
    let rollSpeed: number | undefined;
    if (kind === 'low_beam') {
      height = 1.9;
    } else if (kind === 'shoji_gate') {
      height = 2.3;
    } else if (kind === 'spike_trap') {
      height = 0.95;
      spikeBlades = mesh.getObjectByName('SpikeBlades') ?? undefined;
      if (spikeBlades) spikeBlades.position.y = -0.5;
    } else if (kind === 'snow_boulder') {
      height = 1.65;
      rollSpeed = 6.2 + Math.random() * 3.0;
    } else if (kind === 'fire_jet') {
      height = 2.2;
      flameCone = mesh.getObjectByName('FlameCone') ?? undefined;
      flamePhase = Math.random() * Math.PI * 2;
    }

    this.obstacles.push({
      active: true,
      kind,
      lane,
      z,
      width,
      height,
      broken: false,
      hit: false,
      mesh,
      spikeBlades,
      spikeProgress: 0,
      flameCone,
      flamePhase,
      rollSpeed,
    });
  }

  private spawnCoin(lane: LaneIndex, y: number, z: number): void {
    for (const mesh of this.coinPool) {
      if (!mesh.visible) {
        mesh.visible = true;
        const x = LANE_X[lane];
        mesh.position.set(x, y, z);
        this.coins.push({ active: true, lane, x, y, z, mesh });
        return;
      }
    }
  }

  private spawnCoinLine(lane: LaneIndex, zStart: number, count: number, step = 2.2, y = 0.55): void {
    for (let i = 0; i < count; i++) {
      const z = zStart - i * step;
      if (!this.isOverGap(z) || y > 2.0) {
        this.spawnCoin(lane, y, z);
      }
    }
  }

  private spawnCoinArc(lane: LaneIndex, zStart: number, zEnd: number, count: number, peakY = 2.1): void {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const z = THREE.MathUtils.lerp(zStart, zEnd, t);
      const y = 0.55 + Math.sin(t * Math.PI) * peakY;
      this.spawnCoin(lane, y, z);
    }
  }

  private spawnNextPattern(speed: number): void {
    const spacing = THREE.MathUtils.clamp(14.5 + (speed - 15) * 0.42, 14.5, 22);
    const z = this.lastSpawnZ - spacing;
    this.lastSpawnZ = z;

    const dist = Math.max(0, -z);
    const nearPortal = (dist % WORLD_BIOME_INTERVAL) < 12 || (dist % WORLD_BIOME_INTERVAL) > WORLD_BIOME_INTERVAL - 12;

    if (
      nearPortal ||
      this.isOverGap(z) ||
      this.isOverGap(z - 2) ||
      this.isOverGap(z + 2) ||
      (this.ziplineSection.active && z <= this.ziplineSection.zStart + 8 && z >= this.ziplineSection.zEnd - 10) ||
      (this.wallRunSection.active && z <= this.wallRunSection.zStart + 4 && z >= this.wallRunSection.zEnd - 4)
    ) {
      return;
    }

    const lanes: LaneIndex[] = [-1, 0, 1];
    const roll = Math.random();
    const zoneBiome = getBiomeForDistance(dist);

    if (zoneBiome === 'frozen' && roll < 0.30) {
      const boulderLane = lanes[Math.floor(Math.random() * 3)];
      this.spawnObstacle('snow_boulder', boulderLane, z);
      const open = lanes.filter((l) => l !== boulderLane)[Math.floor(Math.random() * 2)];
      this.spawnCoinLine(open, z + 3.0, 4, 2.1, 0.55);
    } else if (zoneBiome === 'lava' && roll < 0.36) {
      // Erupting Fire Jets in Lava Caves (1 or 2 lanes, always leaving a safe lane!)
      const openLane = lanes[Math.floor(Math.random() * 3)];
      for (const l of lanes) {
        if (l !== openLane) this.spawnObstacle('fire_jet', l, z);
      }
      this.spawnCoinLine(openLane, z + 3.0, 4, 2.1, 0.55);
    } else if (zoneBiome === 'moonlit' && roll < 0.32) {
      // Rooftop shoji gates + lantern-lit coin trails
      const shojiLane = lanes[Math.floor(Math.random() * 3)];
      this.spawnObstacle('shoji_gate', shojiLane, z);
      this.spawnCoinLine(shojiLane, z - 2.4, 4, 2.0, 0.6);
      const other = lanes.filter((l) => l !== shojiLane)[Math.floor(Math.random() * 2)];
      this.spawnObstacle('low_beam', other, z);
    } else if (roll < 0.24) {
      const logLane = lanes[Math.floor(Math.random() * 3)];
      this.spawnObstacle('fallen_log', logLane, z);
      this.spawnCoinArc(logLane, z + 3.2, z - 3.2, 5, 1.9);
    } else if (roll < 0.44) {
      const beamLane = lanes[Math.floor(Math.random() * 3)];
      this.spawnObstacle('low_beam', beamLane, z);
      this.spawnCoinLine(beamLane, z + 3.5, 4, 2.3, 0.35);
      const other = lanes.filter((l) => l !== beamLane)[Math.floor(Math.random() * 2)];
      this.spawnObstacle('fallen_log', other, z);
    } else if (roll < 0.66) {
      const shojiLane = lanes[Math.floor(Math.random() * 3)];
      this.spawnObstacle('shoji_gate', shojiLane, z);
      this.spawnCoinLine(shojiLane, z - 2.4, 3, 2.0, 0.6);
      const otherLanes = lanes.filter((l) => l !== shojiLane);
      const blockLane = otherLanes[Math.floor(Math.random() * 2)];
      this.spawnObstacle('fallen_log', blockLane, z);
    } else if (roll < 0.84) {
      const openLane = lanes[Math.floor(Math.random() * 3)];
      for (const l of lanes) {
        if (l !== openLane) this.spawnObstacle('spike_trap', l, z);
      }
      this.spawnCoinLine(openLane, z + 3.0, 4, 2.1, 0.55);
    } else {
      const shuffled = [...lanes].sort(() => Math.random() - 0.5);
      this.spawnObstacle('fallen_log', shuffled[0], z);
      this.spawnObstacle('low_beam', shuffled[1], z);
      this.spawnObstacle('shoji_gate', shuffled[2], z);
      this.spawnCoinArc(shuffled[0], z + 2.8, z - 2.8, 3, 1.8);
    }
  }

  spawnBurst(x: number, y: number, z: number, count: number, colorHex: number, spread = 4.2, upVel = 4.5): void {
    let spawned = 0;
    this.tmpColorA.setHex(colorHex);
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.4;
      p.y = y + Math.random() * 0.35;
      p.z = z + (Math.random() - 0.5) * 0.4;
      p.vx = (Math.random() - 0.5) * spread;
      p.vy = upVel * (0.4 + Math.random() * 0.8);
      p.vz = (Math.random() - 0.5) * spread;
      p.gravity = 14;
      p.maxLife = 0.28 + Math.random() * 0.32;
      p.life = p.maxLife;
      p.scale = 0.65 + Math.random() * 0.75;
      p.color.copy(this.tmpColorA);
      this.particleMesh.setColorAt(i, this.tmpColorA);
      spawned++;
    }
    if (spawned > 0 && this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  /** Pooled, lightweight frost breath puffs drifting gently upward past Kai in Frozen Fortress. */
  spawnFrostBreath(x: number, y: number, z: number): void {
    let spawned = 0;
    const count = 3;
    this.tmpColorA.setHex(0xe8f7ff);
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.28;
      p.y = y + (Math.random() - 0.5) * 0.12;
      p.z = z + (Math.random() - 0.5) * 0.2;
      p.vx = (Math.random() - 0.5) * 0.95;
      p.vy = 0.55 + Math.random() * 0.45;
      p.vz = 1.6 + Math.random() * 1.1; // drifts slightly back past Kai's face
      p.gravity = -1.2; // gentle upward buoyancy
      p.maxLife = 0.38 + Math.random() * 0.24;
      p.life = p.maxLife;
      p.scale = 1.05 + Math.random() * 0.65;
      p.color.copy(this.tmpColorA);
      this.particleMesh.setColorAt(i, this.tmpColorA);
      spawned++;
    }
    if (spawned > 0 && this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  getDeferredObjects(): THREE.Object3D[] {
    return [];
  }
}

export function createMorningSkyDome(): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(180, 28, 18);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new THREE.Color('#274763') },
      uHorizon: { value: new THREE.Color('#d7e6dc') },
      uWarmSun: { value: new THREE.Color('#f7d5a8') },
      uGround: { value: new THREE.Color('#1c2d2a') },
      uNightAmount: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uWarmSun;
      uniform vec3 uGround;
      uniform float uNightAmount;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -1.0, 1.0);
        vec3 col = h >= 0.0
          ? mix(uHorizon, uZenith, pow(max(h, 1e-4), 0.55))
          : mix(uHorizon, uGround, pow(max(-h, 1e-4), 0.45));

        vec3 celestialDir = normalize(vec3(0.28, 0.28, -0.92));
        float celDot = max(dot(dir, celestialDir), 0.0);
        float sunGlow = pow(celDot, 10.0);
        col = mix(col, uWarmSun, sunGlow * 0.65);

        // Full luminous Moon & twinkling stars in Moonlit Village!
        if (uNightAmount > 0.01 && h > 0.02) {
          float moonDisc = smoothstep(0.9945, 0.9968, celDot);
          float moonHalo = pow(celDot, 28.0) * 0.55;
          col += vec3(0.92, 0.95, 1.0) * (moonDisc * 1.15 + moonHalo) * uNightAmount;

          vec2 starUV = vec2(atan(dir.x, -dir.z) * 48.0, asin(clamp(dir.y, -1.0, 1.0)) * 48.0);
          vec2 starGrid = floor(starUV);
          vec2 starLocal = fract(starUV) - 0.5;
          float rnd = hash21(starGrid);
          if (rnd > 0.962) {
            float dotShape = 1.0 - smoothstep(0.05, 0.18, length(starLocal));
            float twinkle = 0.55 + 0.45 * sin(uTime * 3.2 + rnd * 60.0);
            float starMask = smoothstep(0.06, 0.35, h) * (1.0 - moonDisc) * dotShape;
            col += vec3(0.88, 0.94, 1.0) * twinkle * starMask * uNightAmount * 1.1;
          }
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(skyGeo, skyMat);
  mesh.name = 'MorningSkyDome';
  mesh.frustumCulled = false;
  return mesh;
}
