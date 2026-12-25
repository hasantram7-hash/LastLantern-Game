import * as THREE from 'three';
import type { OutfitPalette, SwordSkin, TrailStyle } from './types';

export type HeroAnimState =
  | 'idle'
  | 'run'
  | 'jump'
  | 'double_jump'
  | 'slide'
  | 'stumble'
  | 'fall'
  | 'zipline'
  | 'wallrun';

interface HeroRig {
  hips?: THREE.Object3D;
  torso?: THREE.Object3D;
  head?: THREE.Object3D;
  upperArmL?: THREE.Object3D;
  upperArmR?: THREE.Object3D;
  forearmL?: THREE.Object3D;
  forearmR?: THREE.Object3D;
  thighL?: THREE.Object3D;
  thighR?: THREE.Object3D;
  shinL?: THREE.Object3D;
  shinR?: THREE.Object3D;
  handSwordL?: THREE.Object3D;
  handSwordR?: THREE.Object3D;
  stormCloak?: THREE.Object3D;
  scarfSegs: THREE.Object3D[];
  cloakSegs: THREE.Object3D[];
}

function createToonGradientMap(): THREE.DataTexture {
  // Crisp 3-band anime cel-shading ramp
  const data = new Uint8Array([92, 92, 92, 255, 178, 178, 178, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createMountainGoldHaoriTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#104c57';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle darker teal weave bands
  ctx.strokeStyle = 'rgba(8, 36, 44, 0.45)';
  ctx.lineWidth = 3;
  for (let y = 16; y < 256; y += 28) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  // Original thin gold mountain-line motif
  ctx.strokeStyle = '#e8c15a';
  ctx.lineWidth = 2.4;
  ctx.lineJoin = 'miter';
  const rows = [72, 148, 220];
  for (const baseY of rows) {
    ctx.beginPath();
    ctx.moveTo(0, baseY);
    ctx.lineTo(36, baseY - 26);
    ctx.lineTo(68, baseY - 6);
    ctx.lineTo(118, baseY - 40);
    ctx.lineTo(164, baseY - 8);
    ctx.lineTo(206, baseY - 32);
    ctx.lineTo(256, baseY);
    ctx.stroke();

    // Inner secondary echo ridge
    ctx.strokeStyle = 'rgba(232, 193, 90, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(14, baseY + 6);
    ctx.lineTo(44, baseY - 14);
    ctx.lineTo(74, baseY + 2);
    ctx.lineTo(118, baseY - 26);
    ctx.lineTo(164, baseY + 2);
    ctx.lineTo(206, baseY - 18);
    ctx.lineTo(246, baseY + 6);
    ctx.stroke();
    ctx.strokeStyle = '#e8c15a';
    ctx.lineWidth = 2.4;
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createCrescentWingCloakTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#121c3b';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle midnight vertical shading
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#18254d');
  grad.addColorStop(1, '#0c1329');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Original silver crescent-and-wing emblem centered on the back
  ctx.save();
  ctx.translate(128, 128);
  ctx.strokeStyle = '#dce8f8';
  ctx.fillStyle = '#dce8f8';
  ctx.lineWidth = 4;

  // Crescent moon
  ctx.beginPath();
  ctx.arc(0, 0, 38, 0.35 * Math.PI, 1.65 * Math.PI, false);
  ctx.arc(14, 0, 30, 1.55 * Math.PI, 0.45 * Math.PI, true);
  ctx.closePath();
  ctx.fill();

  // Swept silver wings left & right
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.scale(dir, 1);
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(24, -8 + i * 14);
      ctx.quadraticCurveTo(64 - i * 8, -30 + i * 16, 94 - i * 14, -18 + i * 20);
      ctx.quadraticCurveTo(62 - i * 8, -10 + i * 16, 24, 4 + i * 14);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createOutlineMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uColor: { value: new THREE.Color(0x0b0e18) },
      uThickness: { value: 0.015 },
    },
    vertexShader: `
      uniform float uThickness;
      void main() {
        vec3 pos = position + normalize(normal) * uThickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
  });
}

export class KaiHero {
  readonly group = new THREE.Group();
  private modelRoot = new THREE.Group();
  private rig: HeroRig = { scarfSegs: [], cloakSegs: [] };
  private mats = new Map<string, THREE.MeshToonMaterial>();
  private contactShadow: THREE.Mesh;
  private slashArcOuter: THREE.Mesh;
  private slashArcInner: THREE.Mesh;
  private slashOuterMat: THREE.MeshBasicMaterial;
  private slashInnerMat: THREE.MeshBasicMaterial;
  private mountainHaoriTex: THREE.CanvasTexture;
  private cloakEmblemTex: THREE.CanvasTexture;

  private runPhase = 0;
  private slashTimer = 0;
  private flipProgress = 0;
  private stumbleTimer = 0;
  private fallTime = 0;
  private animState: HeroAnimState = 'idle';
  private baseHipY = 0.90;
  private activeTrailColor = 0xd6d1c2;
  private activeTrailSecondary = 0xffc864;
  private lanternCoreMat?: THREE.MeshBasicMaterial;
  private lanternHalo?: THREE.Mesh;
  private lanternHaloMat?: THREE.MeshBasicMaterial;

  constructor(gltfScene: THREE.Group) {
    this.group.name = 'KaiHero';
    this.modelRoot.name = 'KaiModelWrapper';
    // Blender -Y exported to +Z; rotate PI around Y so Kai faces -Z (down the track)
    this.modelRoot.rotation.y = Math.PI;
    this.modelRoot.add(gltfScene);
    this.group.add(this.modelRoot);

    const gradientMap = createToonGradientMap();
    const outlineMat = createOutlineMaterial();
    this.mountainHaoriTex = createMountainGoldHaoriTexture();
    this.cloakEmblemTex = createCrescentWingCloakTexture();

    const meshesToOutline: THREE.Mesh[] = [];

    // Convert Kai materials to cel-shaded MeshToonMaterial and collect rig pivots
    gltfScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = false;
        const src = obj.material as THREE.MeshStandardMaterial;
        const name = src?.name || obj.name;

        let toon = this.mats.get(name);
        if (!toon) {
          toon = new THREE.MeshToonMaterial({
            color: src?.color ? src.color.clone() : new THREE.Color(0xffffff),
            emissive: src?.emissive ? src.emissive.clone() : new THREE.Color(0x000000),
            emissiveIntensity: src?.emissiveIntensity ?? 1.0,
            gradientMap,
          });
          toon.name = name;
          if (name === 'CloakMat') {
            toon.side = THREE.DoubleSide;
          }
          this.mats.set(name, toon);
        }
        obj.material = toon;

        // Add clean dark anime outlines to all body/hair/cloak meshes (skip tiny glowing eyes)
        if (name !== 'EyeGlow') {
          meshesToOutline.push(obj);
        }
      }
      switch (obj.name) {
        case 'Hips':
          this.rig.hips = obj;
          this.baseHipY = obj.position.y;
          break;
        case 'Torso':
          this.rig.torso = obj;
          break;
        case 'Head':
          this.rig.head = obj;
          break;
        case 'UpperArmL':
          this.rig.upperArmL = obj;
          break;
        case 'UpperArmR':
          this.rig.upperArmR = obj;
          break;
        case 'ForearmL':
          this.rig.forearmL = obj;
          break;
        case 'ForearmR':
          this.rig.forearmR = obj;
          break;
        case 'ThighL':
          this.rig.thighL = obj;
          break;
        case 'ThighR':
          this.rig.thighR = obj;
          break;
        case 'ShinL':
          this.rig.shinL = obj;
          break;
        case 'ShinR':
          this.rig.shinR = obj;
          break;
        case 'HandSwordL':
          this.rig.handSwordL = obj;
          break;
        case 'HandSwordR':
          this.rig.handSwordR = obj;
          break;
        case 'StormCloak':
          this.rig.stormCloak = obj;
          break;
      }
    });

    for (const mesh of meshesToOutline) {
      const outline = new THREE.Mesh(mesh.geometry, outlineMat);
      outline.name = `${mesh.name}_Outline`;
      outline.castShadow = false;
      outline.receiveShadow = false;
      mesh.add(outline);
    }

    for (let i = 0; i < 6; i++) {
      const seg = gltfScene.getObjectByName(`ScarfSeg${i}`);
      if (seg) this.rig.scarfSegs.push(seg);
    }
    for (let i = 0; i < 4; i++) {
      const seg = gltfScene.getObjectByName(`CloakSeg${i}`);
      if (seg) this.rig.cloakSegs.push(seg);
    }

    // Apply emblem texture specifically to upper-back cloak panel (CloakMesh1) so it displays one clean silver emblem
    const cloakPanel = gltfScene.getObjectByName('CloakMesh1');
    if (cloakPanel instanceof THREE.Mesh) {
      const emblemMat = new THREE.MeshToonMaterial({
        color: 0xffffff,
        map: this.cloakEmblemTex,
        gradientMap,
        side: THREE.DoubleSide,
      });
      emblemMat.name = 'CloakEmblemMat';
      cloakPanel.material = emblemMat;
      this.mats.set('CloakEmblemMat', emblemMat);
    }

    // Small glowing lantern hanging from Kai's belt (hips)
    if (this.rig.hips) {
      const lanternGrp = new THREE.Group();
      lanternGrp.name = 'BeltLantern';
      lanternGrp.position.set(0.25, -0.04, -0.10);
      const capMat = new THREE.MeshToonMaterial({ color: 0x1e202b, gradientMap });
      this.lanternCoreMat = new THREE.MeshBasicMaterial({ color: 0xffcf6b });
      const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.055, 0.028, 6), capMat);
      capTop.position.y = 0.065;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.042, 0.11, 6), this.lanternCoreMat);
      body.position.y = 0.0;
      const capBot = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.036, 0.022, 6), capMat);
      capBot.position.y = -0.062;
      this.lanternHaloMat = new THREE.MeshBasicMaterial({
        color: 0xffb84d,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.lanternHalo = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), this.lanternHaloMat);
      lanternGrp.add(capTop, body, capBot, this.lanternHalo);
      this.rig.hips.add(lanternGrp);
    }

    // Grounded contact shadow decal
    const shadowGeo = new THREE.PlaneGeometry(1.35, 1.35);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      uniforms: { uOpacity: { value: 0.48 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float alpha = (1.0 - smoothstep(0.18, 1.0, d)) * uOpacity;
          gl_FragColor = vec4(0.03, 0.05, 0.09, alpha);
        }
      `,
    });
    this.contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadow.position.y = 0.025;
    this.group.add(this.contactShadow);

    // Dual-layer anime crescent sword slash trail arc in front of Kai
    const outerGeo = new THREE.RingGeometry(0.62, 1.52, 22, 1, -Math.PI * 0.48, Math.PI * 0.96);
    outerGeo.rotateX(-Math.PI / 2);
    this.slashOuterMat = new THREE.MeshBasicMaterial({
      color: 0xff4b5c,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.slashArcOuter = new THREE.Mesh(outerGeo, this.slashOuterMat);
    this.slashArcOuter.position.set(0, 1.08, -0.58);
    this.slashArcOuter.rotation.z = 0.28;
    this.group.add(this.slashArcOuter);

    const innerGeo = new THREE.RingGeometry(0.92, 1.32, 22, 1, -Math.PI * 0.44, Math.PI * 0.88);
    innerGeo.rotateX(-Math.PI / 2);
    this.slashInnerMat = new THREE.MeshBasicMaterial({
      color: 0xfff4e0,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.slashArcInner = new THREE.Mesh(innerGeo, this.slashInnerMat);
    this.slashArcInner.position.set(0, 1.10, -0.58);
    this.slashArcInner.rotation.z = 0.28;
    this.group.add(this.slashArcInner);
  }

  applyOutfit(palette: OutfitPalette): void {
    const setCol = (name: string, hex: number, emissiveHex?: number) => {
      const m = this.mats.get(name);
      if (!m) return;
      m.color.setHex(hex);
      if (emissiveHex !== undefined) {
        m.emissive.setHex(emissiveHex);
      }
    };

    const primaryMat = this.mats.get('OutfitPrimary');
    if (primaryMat) {
      if (palette.haoriPattern === 'mountain_gold') {
        primaryMat.map = this.mountainHaoriTex;
        primaryMat.color.setHex(0xffffff);
      } else {
        primaryMat.map = null;
        primaryMat.color.setHex(palette.primary);
      }
      primaryMat.needsUpdate = true;
    }

    setCol('OutfitAccent', palette.accent);
    setCol('ScarfMat', palette.scarf, palette.scarf);
    setCol('MaskMat', palette.mask);
    setCol('EyeGlow', palette.eyeGlow, palette.eyeGlow);
    setCol('HairMat', palette.hair);
    setCol('HairStreakMat', palette.hairStreak);
    setCol('WrapMat', palette.uniform);

    if (this.rig.stormCloak) {
      this.rig.stormCloak.visible = Boolean(palette.hasStormCloak);
    }
    if (palette.cloakColor !== undefined) {
      setCol('CloakMat', palette.cloakColor);
    }
  }

  applySword(sword: SwordSkin): void {
    const steel = this.mats.get('SteelMat');
    if (steel) {
      steel.color.setHex(sword.bladeColor);
      steel.emissive.setHex(sword.bladeEmissive);
      steel.emissiveIntensity = 0.65;
    }
    const gold = this.mats.get('GoldMat');
    if (gold) {
      gold.color.setHex(sword.guardColor);
    }
    this.slashOuterMat.color.setHex(sword.slashColor);
  }

  applyTrail(trail: TrailStyle): void {
    this.activeTrailColor = trail.color;
    this.activeTrailSecondary = trail.secondaryColor;
  }

  getTrailColors(): [number, number] {
    return [this.activeTrailColor, this.activeTrailSecondary];
  }

  setLanternBrightness(level: number): void {
    const t = THREE.MathUtils.clamp(level, 0, 1);
    if (this.lanternCoreMat) {
      this.lanternCoreMat.color.setHex(0x6b3518).lerp(new THREE.Color(0xffe680), t);
    }
    if (this.lanternHalo && this.lanternHaloMat) {
      this.lanternHaloMat.opacity = 0.05 + t * 0.40;
      const sc = 0.55 + t * 0.85;
      this.lanternHalo.scale.setScalar(sc);
    }
  }

  setState(state: HeroAnimState): void {
    if (this.animState !== state) {
      this.animState = state;
      if (state === 'double_jump') this.flipProgress = 0;
      if (state === 'stumble') this.stumbleTimer = 0.48;
      if (state === 'fall') this.fallTime = 0;
    }
  }

  triggerSlash(): void {
    this.slashTimer = 0.28;
  }

  resetPose(): void {
    this.animState = 'idle';
    this.runPhase = 0;
    this.slashTimer = 0;
    this.flipProgress = 0;
    this.stumbleTimer = 0;
    this.fallTime = 0;
    this.modelRoot.rotation.set(0, Math.PI, 0);
    this.modelRoot.position.set(0, 0, 0);
    this.slashOuterMat.opacity = 0;
    this.slashInnerMat.opacity = 0;
  }

  setPreviewYaw(yaw: number): void {
    this.modelRoot.rotation.set(0, yaw, 0);
  }

  update(
    dt: number,
    speed: number,
    laneBank: number,
    groundHeight: number,
    wallRunSide: -1 | 0 | 1 = 0,
    previewSpin = false,
  ): void {
    const r = this.rig;
    const speedRatio = THREE.MathUtils.clamp((speed - 12) / 18, 0, 1);

    // Contact shadow tracks ground height under Kai
    const heightAboveGround = Math.max(0, this.group.position.y - groundHeight);
    this.contactShadow.position.y = groundHeight - this.group.position.y + 0.025;
    const shadowScale = THREE.MathUtils.clamp(1.0 - heightAboveGround * 0.22, 0.42, 1.0);
    this.contactShadow.scale.setScalar(shadowScale);
    const shMat = this.contactShadow.material as THREE.ShaderMaterial;
    shMat.uniforms.uOpacity.value = groundHeight < -1 ? 0.0 : 0.46 * shadowScale;

    if (previewSpin) {
      this.modelRoot.rotation.y += dt * 0.95;
      this.modelRoot.rotation.z = 0;
    } else {
      this.modelRoot.rotation.y = Math.PI;
      const targetRoll =
        this.animState === 'wallrun' ? wallRunSide * 0.56 : -laneBank * 0.24;
      this.modelRoot.rotation.z = THREE.MathUtils.lerp(this.modelRoot.rotation.z, targetRoll, Math.min(1, dt * 14));
    }

    if (this.animState === 'idle') {
      this.runPhase += dt * 2.5;
      const breathe = Math.sin(this.runPhase) * 0.025;
      if (r.hips) {
        r.hips.position.y = this.baseHipY + breathe;
        r.hips.rotation.set(0, 0, 0);
      }
      if (r.torso) r.torso.rotation.set(0.06, Math.sin(this.runPhase * 0.5) * 0.05, 0);
      if (r.head) r.head.rotation.set(-0.04, Math.sin(this.runPhase * 0.4) * 0.08, 0);
      if (r.thighL) r.thighL.rotation.set(-0.08, 0, 0.05);
      if (r.thighR) r.thighR.rotation.set(0.08, 0, -0.05);
      if (r.shinL) r.shinL.rotation.set(0.12, 0, 0);
      if (r.shinR) r.shinR.rotation.set(0.08, 0, 0);
      if (r.upperArmL) r.upperArmL.rotation.set(0.12, 0, 0.16);
      if (r.upperArmR) r.upperArmR.rotation.set(-0.1, 0, -0.16);
      if (r.forearmL) r.forearmL.rotation.set(-0.35, 0, 0);
      if (r.forearmR) r.forearmR.rotation.set(-0.4, 0, 0);
      this.modelRoot.rotation.x = 0;
    } else if (this.animState === 'run' || this.animState === 'wallrun') {
      this.runPhase += dt * (10.0 + speed * 0.44);
      const s = Math.sin(this.runPhase);
      const c = Math.cos(this.runPhase);
      const bounce = Math.abs(c) * 0.09;

      if (r.hips) {
        r.hips.position.y = this.baseHipY - 0.06 + bounce;
        r.hips.rotation.set(0, s * 0.13, 0);
      }
      // Forward-leaning anime ninja sprint
      if (r.torso) r.torso.rotation.set(0.38 + speedRatio * 0.14, -s * 0.15, 0);
      if (r.head) r.head.rotation.set(-0.28, s * 0.06, 0);

      if (r.thighL) r.thighL.rotation.set(s * 0.96, 0, 0);
      if (r.thighR) r.thighR.rotation.set(-s * 0.96, 0, 0);
      if (r.shinL) r.shinL.rotation.set(Math.max(0, -c) * 1.18 + 0.16, 0, 0);
      if (r.shinR) r.shinR.rotation.set(Math.max(0, c) * 1.18 + 0.16, 0, 0);

      // Swept-back anime ninja arms with dynamic pump
      if (r.upperArmL) r.upperArmL.rotation.set(-0.78 - s * 0.42, 0, 0.22);
      if (r.upperArmR) r.upperArmR.rotation.set(-0.78 + s * 0.42, 0, -0.22);
      if (r.forearmL) r.forearmL.rotation.set(-0.38, 0, 0);
      if (r.forearmR) r.forearmR.rotation.set(-0.38, 0, 0);
      this.modelRoot.rotation.x = 0;
    } else if (this.animState === 'jump') {
      if (r.hips) {
        r.hips.position.y = this.baseHipY;
        r.hips.rotation.set(0, 0, 0);
      }
      if (r.torso) r.torso.rotation.set(0.24, 0, 0);
      if (r.head) r.head.rotation.set(-0.16, 0, 0);
      if (r.thighL) r.thighL.rotation.set(0.88, 0, 0);
      if (r.shinL) r.shinL.rotation.set(1.18, 0, 0);
      if (r.thighR) r.thighR.rotation.set(-0.44, 0, 0);
      if (r.shinR) r.shinR.rotation.set(0.68, 0, 0);
      if (r.upperArmL) r.upperArmL.rotation.set(-0.85, 0, 0.36);
      if (r.upperArmR) r.upperArmR.rotation.set(0.55, 0, -0.34);
      if (r.forearmL) r.forearmL.rotation.set(-0.4, 0, 0);
      if (r.forearmR) r.forearmR.rotation.set(-0.6, 0, 0);
      this.modelRoot.rotation.x = 0;
    } else if (this.animState === 'double_jump') {
      this.flipProgress = Math.min(1, this.flipProgress + dt * 2.75);
      this.modelRoot.rotation.x = -this.flipProgress * Math.PI * 2;
      if (r.hips) {
        r.hips.position.y = this.baseHipY;
        r.hips.rotation.set(0, 0, 0);
      }
      if (r.torso) r.torso.rotation.set(0.58, 0, 0);
      if (r.thighL) r.thighL.rotation.set(1.28, 0, 0);
      if (r.thighR) r.thighR.rotation.set(1.28, 0, 0);
      if (r.shinL) r.shinL.rotation.set(1.48, 0, 0);
      if (r.shinR) r.shinR.rotation.set(1.48, 0, 0);
      if (r.upperArmL) r.upperArmL.rotation.set(0.6, 0, 0.25);
      if (r.upperArmR) r.upperArmR.rotation.set(0.6, 0, -0.25);
    } else if (this.animState === 'slide') {
      this.modelRoot.rotation.x = 0;
      if (r.hips) {
        r.hips.position.y = 0.30;
        r.hips.rotation.set(-1.14, 0.25, 0);
      }
      if (r.torso) r.torso.rotation.set(0.36, -0.25, 0);
      if (r.head) r.head.rotation.set(0.56, 0, 0);
      if (r.thighL) r.thighL.rotation.set(0.25, 0, 0);
      if (r.shinL) r.shinL.rotation.set(0.15, 0, 0);
      if (r.thighR) r.thighR.rotation.set(0.95, 0, 0);
      if (r.shinR) r.shinR.rotation.set(1.35, 0, 0);
      if (r.upperArmL) r.upperArmL.rotation.set(-0.5, 0, 0.52);
      if (r.upperArmR) r.upperArmR.rotation.set(0.4, 0, -0.42);
    } else if (this.animState === 'zipline') {
      this.runPhase += dt * 5.2;
      const swayZ = Math.sin(this.runPhase * 0.85) * 0.14 + laneBank * 0.16;
      const swayX = 0.28 + Math.sin(this.runPhase * 0.55) * 0.08;
      this.modelRoot.rotation.x = THREE.MathUtils.lerp(this.modelRoot.rotation.x, swayX, Math.min(1, dt * 10));
      this.modelRoot.rotation.z = THREE.MathUtils.lerp(this.modelRoot.rotation.z, swayZ, Math.min(1, dt * 10));
      if (r.hips) {
        r.hips.position.y = this.baseHipY;
        r.hips.rotation.set(-0.22, Math.sin(this.runPhase * 0.65) * 0.08, swayZ * 0.55);
      }
      if (r.torso) r.torso.rotation.set(-0.14, 0, -swayZ * 0.25);
      if (r.head) r.head.rotation.set(-0.18, 0, 0);
      // Both arms raised overhead holding zipline handle firmly
      if (r.upperArmL) r.upperArmL.rotation.set(2.94, 0, 0.12);
      if (r.upperArmR) r.upperArmR.rotation.set(2.94, 0, -0.12);
      if (r.forearmL) r.forearmL.rotation.set(0.14, 0, 0);
      if (r.forearmR) r.forearmR.rotation.set(0.14, 0, 0);
      if (r.thighL) r.thighL.rotation.set(-0.42 + Math.sin(this.runPhase * 0.9) * 0.14, 0, 0.06);
      if (r.thighR) r.thighR.rotation.set(-0.62 - Math.sin(this.runPhase * 0.9) * 0.14, 0, -0.06);
      if (r.shinL) r.shinL.rotation.set(0.62 + Math.sin(this.runPhase * 0.9 + 0.6) * 0.12, 0, 0);
      if (r.shinR) r.shinR.rotation.set(0.92 - Math.sin(this.runPhase * 0.9 + 0.6) * 0.12, 0, 0);
    } else if (this.animState === 'stumble') {
      this.stumbleTimer = Math.max(0, this.stumbleTimer - dt);
      const w = Math.sin(this.stumbleTimer * 26);
      this.modelRoot.rotation.x = -0.24;
      if (r.hips) {
        r.hips.position.y = this.baseHipY - 0.1;
        r.hips.rotation.set(0, w * 0.25, w * 0.14);
      }
      if (r.torso) r.torso.rotation.set(-0.22, w * 0.2, 0);
      if (r.upperArmL) r.upperArmL.rotation.set(0.9, 0, 0.6);
      if (r.upperArmR) r.upperArmR.rotation.set(0.9, 0, -0.6);
    } else if (this.animState === 'fall') {
      this.fallTime += dt;
      this.modelRoot.rotation.x = Math.min(Math.PI * 0.55, this.fallTime * 3.8);
      if (r.hips) r.hips.position.y = Math.max(0.25, this.baseHipY - this.fallTime * 1.2);
      if (r.upperArmL) r.upperArmL.rotation.set(1.4, 0, 0.5);
      if (r.upperArmR) r.upperArmR.rotation.set(1.4, 0, -0.5);
    }

    // Dual-katana sword slash upper-body overlay
    if (this.slashTimer > 0) {
      this.slashTimer = Math.max(0, this.slashTimer - dt);
      const t = 1 - this.slashTimer / 0.28;
      const swing = Math.sin(t * Math.PI);
      if (r.torso) r.torso.rotation.y = (0.5 - t) * 1.45;
      if (r.upperArmR) r.upperArmR.rotation.set(1.2, (0.5 - t) * 1.95, -0.65);
      if (r.upperArmL) r.upperArmL.rotation.set(0.95, -(0.5 - t) * 1.4, 0.55);
      if (r.forearmR) r.forearmR.rotation.set(-0.2, 0, 0);
      if (r.forearmL) r.forearmL.rotation.set(-0.25, 0, 0);
      if (r.handSwordR) r.handSwordR.visible = true;
      if (r.handSwordL) r.handSwordL.visible = true;

      this.slashOuterMat.opacity = swing * 0.90;
      this.slashInnerMat.opacity = swing * 0.85;
      const arcRotY = -0.95 + t * 2.25;
      this.slashArcOuter.rotation.y = arcRotY;
      this.slashArcInner.rotation.y = arcRotY;
      const sc = 0.88 + swing * 0.48;
      this.slashArcOuter.scale.set(sc, sc, sc);
      this.slashArcInner.scale.set(sc, sc, sc);
    } else {
      if (r.handSwordR) r.handSwordR.visible = previewSpin;
      if (r.handSwordL) r.handSwordL.visible = false;
      this.slashOuterMat.opacity = 0;
      this.slashInnerMat.opacity = 0;
    }

    // Dynamic speed-reactive flowing crimson scarf (6 chained segments)
    const scarfLift = this.animState === 'idle' ? -0.52 : -0.16 + speedRatio * 0.24;
    for (let i = 0; i < r.scarfSegs.length; i++) {
      const seg = r.scarfSegs[i];
      const waveY = Math.sin(this.runPhase * 0.9 - i * 0.8) * (0.11 + speedRatio * 0.15);
      const waveX = Math.cos(this.runPhase * 0.75 - i * 0.9) * (0.09 + speedRatio * 0.15);
      seg.rotation.x = (i === 0 ? scarfLift : 0) + waveX;
      seg.rotation.y = waveY + laneBank * 0.16;
    }

    // Dynamic Storm Ronin cloak (flows & reacts to running, jumping, turning, stays compact so path stays clear)
    if (r.stormCloak?.visible) {
      const isAir = this.animState === 'jump' || this.animState === 'double_jump' || this.animState === 'zipline';
      const baseBillow = this.animState === 'idle' ? 0.10 : isAir ? 0.48 : 0.28 + speedRatio * 0.22;
      for (let i = 0; i < r.cloakSegs.length; i++) {
        const seg = r.cloakSegs[i];
        const flutter = Math.sin(this.runPhase * 0.85 - i * 0.75) * (0.06 + speedRatio * 0.09);
        const turnSway = -laneBank * (0.09 + i * 0.035);
        seg.rotation.x = (i === 0 ? baseBillow : 0.06) + flutter;
        seg.rotation.z = turnSway;
      }
    }
  }
}
