import * as THREE from 'three';
import type { GraphicsQuality } from './types';

export type BambooSectionType =
  | 'dense_bamboo_grove'
  | 'waterfall_pond_gorge'
  | 'grand_pagoda_terrace'
  | 'arched_bridge_stream'
  | 'guardian_shrine_avenue'
  | 'misty_tea_pavilion'
  | 'sunken_moss_ruins';

export const BAMBOO_SECTION_TYPES: BambooSectionType[] = [
  'dense_bamboo_grove',
  'waterfall_pond_gorge',
  'grand_pagoda_terrace',
  'arched_bridge_stream',
  'guardian_shrine_avenue',
  'misty_tea_pavilion',
  'sunken_moss_ruins',
];

export interface BambooPBRTextures {
  stoneAlbedo: THREE.Texture;
  stoneNormal: THREE.Texture;
  stoneRoughness: THREE.Texture;
  barkAlbedo: THREE.Texture;
  barkNormal: THREE.Texture;
  barkRoughness: THREE.Texture;
  groundAlbedo: THREE.Texture;
  groundNormal: THREE.Texture;
  groundRoughness: THREE.Texture;
}

export interface BambooOcclusionUniforms {
  uOccCamPos: { value: THREE.Vector3 };
  uOccKaiPos: { value: THREE.Vector3 };
  uOccEnabled: { value: number };
}

/** Merges multiple indexed/non-indexed BufferGeometries into one lean BufferGeometry. */
function mergeGeometriesSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  let hasUv = true;
  let hasColor = false;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
    if (!g.attributes.uv) hasUv = false;
    if (g.attributes.color) hasColor = true;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = hasUv ? new Float32Array(totalVerts * 2) : null;
  const col = hasColor ? new Float32Array(totalVerts * 3) : null;

  let offset = 0;
  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const count = g.attributes.position.count;
    pos.set(g.attributes.position.array as Float32Array, offset * 3);
    norm.set(g.attributes.normal.array as Float32Array, offset * 3);
    if (uv && g.attributes.uv) {
      uv.set(g.attributes.uv.array as Float32Array, offset * 2);
    }
    if (col) {
      if (g.attributes.color) {
        col.set(g.attributes.color.array as Float32Array, offset * 3);
      } else {
        for (let i = 0; i < count * 3; i++) col[offset * 3 + i] = 1.0;
      }
    }
    offset += count;
    if (g !== geos[nonIndexed.indexOf(g)]) g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  if (uv) out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

/** LOD0 realistic bamboo stalk with segmented nodal rings (height = 15.5m). */
function createSegmentedBambooGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const totalH = 15.5;
  const segments = 5;
  const segH = totalH / segments;

  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const rBot = THREE.MathUtils.lerp(0.19, 0.115, t0);
    const rTop = THREE.MathUtils.lerp(0.19, 0.115, t1);
    const cyl = new THREE.CylinderGeometry(rTop, rBot, segH, 7, 1, true);
    cyl.translate(0, i * segH + segH * 0.5, 0);
    parts.push(cyl);

    // Raised bamboo joint ring at each node
    if (i > 0) {
      const ring = new THREE.TorusGeometry(rBot * 1.06, 0.028, 4, 7);
      ring.rotateX(Math.PI / 2);
      ring.translate(0, i * segH, 0);
      parts.push(ring);
    }
  }

  const merged = mergeGeometriesSimple(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** LOD1 lean far-distance bamboo stalk (5 sides, no nodal rings). */
function createFarBambooGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.11, 0.19, 15.5, 5, 1, true);
  geo.translate(0, 7.75, 0);
  return geo;
}

/** Slender lanceolate bamboo leaf spray cluster (12 tapered arching blades, vertex-colored). */
function createBambooLeafSprayGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const pushTri = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    ca: [number, number, number],
    cb: [number, number, number],
    cc: [number, number, number],
  ) => {
    const ab = new THREE.Vector3().subVectors(b, a);
    const ac = new THREE.Vector3().subVectors(c, a);
    const n = new THREE.Vector3().crossVectors(ab, ac).normalize();
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    normals.push(n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z);
    colors.push(...ca, ...cb, ...cc);
  };

  const bladeCount = 12;
  for (let i = 0; i < bladeCount; i++) {
    const yaw = (i / bladeCount) * Math.PI * 2 + (i % 3) * 0.25;
    const len = 1.05 + (i % 4) * 0.28;
    const width = 0.085 + (i % 3) * 0.018;
    const pitch = 0.22 + (i % 3) * 0.22;
    const droop = -0.32 - (i % 4) * 0.08;
    const baseY = (i % 3) * 0.22 - 0.15;

    const dirX = Math.cos(yaw);
    const dirZ = Math.sin(yaw);
    const sideX = -dirZ;
    const sideZ = dirX;

    const p0 = new THREE.Vector3(dirX * 0.06, baseY, dirZ * 0.06);
    const pMidL = new THREE.Vector3(
      dirX * len * 0.48 + sideX * width,
      baseY + Math.sin(pitch) * len * 0.42,
      dirZ * len * 0.48 + sideZ * width,
    );
    const pMidR = new THREE.Vector3(
      dirX * len * 0.48 - sideX * width,
      baseY + Math.sin(pitch) * len * 0.42,
      dirZ * len * 0.48 - sideZ * width,
    );
    const pTip = new THREE.Vector3(
      dirX * len,
      baseY + Math.sin(pitch) * len * 0.3 + droop,
      dirZ * len,
    );

    const cBase: [number, number, number] = [0.22, 0.42, 0.18];
    const cMid: [number, number, number] = [0.36, 0.62, 0.24];
    const cTip: [number, number, number] = [0.58, 0.78, 0.30];

    pushTri(p0, pMidL, pMidR, cBase, cMid, cMid);
    pushTri(pMidL, pTip, pMidR, cMid, cTip, cMid);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

/** Graceful arching forest fern cluster (7 curved pinnate fronds, vertex-colored). */
function createFernClusterGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const pushTri = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    ca: [number, number, number],
    cb: [number, number, number],
    cc: [number, number, number],
  ) => {
    const ab = new THREE.Vector3().subVectors(b, a);
    const ac = new THREE.Vector3().subVectors(c, a);
    const n = new THREE.Vector3().crossVectors(ab, ac).normalize();
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    normals.push(n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z);
    colors.push(...ca, ...cb, ...cc);
  };

  const fronds = 7;
  for (let i = 0; i < fronds; i++) {
    const yaw = (i / fronds) * Math.PI * 2 + (i % 2) * 0.2;
    const len = 1.15 + (i % 3) * 0.24;
    const w1 = 0.22;
    const w2 = 0.16;
    const dx = Math.cos(yaw);
    const dz = Math.sin(yaw);
    const sx = -dz;
    const sz = dx;

    const p0 = new THREE.Vector3(0, 0.04, 0);
    const p1L = new THREE.Vector3(dx * len * 0.36 + sx * w1, 0.42, dz * len * 0.36 + sz * w1);
    const p1R = new THREE.Vector3(dx * len * 0.36 - sx * w1, 0.42, dz * len * 0.36 - sz * w1);
    const p2L = new THREE.Vector3(dx * len * 0.72 + sx * w2, 0.48, dz * len * 0.72 + sz * w2);
    const p2R = new THREE.Vector3(dx * len * 0.72 - sx * w2, 0.48, dz * len * 0.72 - sz * w2);
    const pTip = new THREE.Vector3(dx * len, 0.16, dz * len);

    const c0: [number, number, number] = [0.12, 0.28, 0.11];
    const c1: [number, number, number] = [0.22, 0.48, 0.16];
    const c2: [number, number, number] = [0.34, 0.62, 0.22];
    const c3: [number, number, number] = [0.48, 0.72, 0.26];

    pushTri(p0, p1L, p1R, c0, c1, c1);
    pushTri(p1L, p2L, p1R, c1, c2, c1);
    pushTri(p1R, p2L, p2R, c1, c2, c2);
    pushTri(p2L, pTip, p2R, c2, c3, c2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

/** Organic grass tuft (10 slender curved blades with root AO). */
function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const pushTri = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    ca: [number, number, number],
    cb: [number, number, number],
    cc: [number, number, number],
  ) => {
    const ab = new THREE.Vector3().subVectors(b, a);
    const ac = new THREE.Vector3().subVectors(c, a);
    const n = new THREE.Vector3().crossVectors(ab, ac).normalize();
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    normals.push(n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z);
    colors.push(...ca, ...cb, ...cc);
  };

  const blades = 10;
  for (let i = 0; i < blades; i++) {
    const ang = (i / blades) * Math.PI * 2 + (i % 3) * 0.3;
    const rad = 0.08 + (i % 4) * 0.06;
    const bx = Math.cos(ang) * rad;
    const bz = Math.sin(ang) * rad;
    const h = 0.48 + (i % 4) * 0.14;
    const lean = 0.18 + (i % 3) * 0.11;
    const w = 0.042;
    const sx = -Math.sin(ang) * w;
    const sz = Math.cos(ang) * w;

    const pL = new THREE.Vector3(bx + sx, 0.0, bz + sz);
    const pR = new THREE.Vector3(bx - sx, 0.0, bz - sz);
    const pTip = new THREE.Vector3(bx + Math.cos(ang) * lean, h, bz + Math.sin(ang) * lean);

    const cRoot: [number, number, number] = [0.14, 0.25, 0.11];
    const cTip: [number, number, number] = [0.46, 0.64, 0.24];
    pushTri(pL, pTip, pR, cRoot, cTip, cRoot);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

/** Displaced irregular boulder with vertex-colored velvet moss on upward faces. */
function createMossyRockGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.95, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n1 = Math.sin(x * 3.1 + 0.7) * Math.cos(z * 2.7 - 0.4) * 0.20;
    const n2 = Math.sin(y * 4.2 + x * 2.1) * 0.12;
    const d = 1.0 + n1 + n2;
    let ny = y * 0.72 * d;
    if (ny < -0.35) ny = -0.35;
    pos.setXYZ(i, x * 1.15 * d, ny + 0.35, z * 1.05 * d);
  }
  geo.computeVertexNormals();
  const norm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const ny = norm.getY(i);
    const py = pos.getY(i);
    const mossMix = THREE.MathUtils.clamp((ny - 0.38) * 2.1, 0, 1);
    const ao = THREE.MathUtils.clamp(0.55 + py * 0.45, 0.52, 1.0);
    // Blend weathered granite grey into lush forest moss green on top faces
    const r = THREE.MathUtils.lerp(0.42, 0.25, mossMix) * ao;
    const g = THREE.MathUtils.lerp(0.45, 0.50, mossMix) * ao;
    const b = THREE.MathUtils.lerp(0.43, 0.22, mossMix) * ao;
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Sculpted ridged mountain peak for atmospheric distant silhouettes. */
function createRidgedMountainGeometry(): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(22, 54, 12, 5);
  geo.translate(0, 24, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const hRatio = THREE.MathUtils.clamp(y / 52, 0, 1);
    const ang = Math.atan2(z, x);
    const ridge = (Math.abs(Math.sin(ang * 3.0 + hRatio * 1.4)) * 0.22 + Math.cos(ang * 5.0 - hRatio * 2.2) * 0.10) * (1.0 - hRatio * 0.55);
    const scale = 1.0 + ridge;
    pos.setXYZ(i, x * scale, y + Math.sin(ang * 4.0) * 2.0 * hRatio * (1.0 - hRatio), z * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

export class BambooTempleScenery {
  readonly group = new THREE.Group();

  // Dedicated Bamboo Temple PBR materials
  readonly deckMat: THREE.MeshStandardMaterial;
  readonly bankMat: THREE.MeshStandardMaterial;
  readonly curbMat: THREE.MeshStandardMaterial;
  readonly pondWaterMat: THREE.ShaderMaterial;

  // Instanced foliage, rocks, fallen leaves, god-rays, valley mist, distant mountains
  private bambooLod0: THREE.InstancedMesh;
  private bambooLod0Base: THREE.Matrix4[] = [];
  private bambooLod0Z: number[] = [];
  private bambooLod0Max: number;

  private bambooLod1: THREE.InstancedMesh;
  private bambooLod1Base: THREE.Matrix4[] = [];
  private bambooLod1Z: number[] = [];
  private bambooLod1Max: number;

  private leafSprayMesh: THREE.InstancedMesh;
  private leafSprayBase: THREE.Matrix4[] = [];
  private leafSprayZ: number[] = [];
  private leafSprayMax: number;

  private fernMesh: THREE.InstancedMesh;
  private fernBase: THREE.Matrix4[] = [];
  private fernZ: number[] = [];
  private fernMax: number;

  private grassMesh: THREE.InstancedMesh;
  private grassBase: THREE.Matrix4[] = [];
  private grassZ: number[] = [];
  private grassMax: number;

  private rockMesh: THREE.InstancedMesh;
  private rockBase: THREE.Matrix4[] = [];
  private rockZ: number[] = [];
  private rockMax: number;

  private fallenLeafMesh: THREE.InstancedMesh;
  private fallenLeafBase: THREE.Matrix4[] = [];
  private fallenLeafZ: number[] = [];
  private fallenLeafMax: number;

  private godRayMesh: THREE.InstancedMesh;
  private godRayBase: THREE.Matrix4[] = [];
  private godRayZ: number[] = [];
  private godRayMax: number;

  private valleyMistMesh: THREE.InstancedMesh;
  private valleyMistBase: THREE.Matrix4[] = [];
  private valleyMistZ: number[] = [];
  private valleyMistMax: number;

  private distantMtnMesh: THREE.InstancedMesh;
  private distantMtnBase: THREE.Matrix4[] = [];
  private distantMtnZ: number[] = [];

  private quality: GraphicsQuality = 'high';
  private totalSpan: number;
  private dummy = new THREE.Object3D();

  // Shuffle-bag for 7 distinct road sections so it never repeats predictably
  private sectionBag: BambooSectionType[] = [];
  private lastSection: BambooSectionType | null = null;

  constructor(
    textures: BambooPBRTextures,
    shaderTime: { value: number },
    occUniforms: BambooOcclusionUniforms,
    attachOcclusionFade: (mat: THREE.Material, occ: BambooOcclusionUniforms, keySuffix: string) => void,
    trackWidth: number,
    totalSpan: number,
  ) {
    this.group.name = 'BambooTempleCinematicScenery';
    this.totalSpan = totalSpan;

    // Configure tiling & colorSpaces (sRGB on albedo ONLY; linear on normal & roughness!)
    const prepTex = (t: THREE.Texture, rx: number, ry: number, isColor: boolean) => {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 4;
    };

    prepTex(textures.stoneAlbedo, 2.0, 4.0, true);
    prepTex(textures.stoneNormal, 2.0, 4.0, false);
    prepTex(textures.stoneRoughness, 2.0, 4.0, false);

    prepTex(textures.barkAlbedo, 1.0, 5.0, true);
    prepTex(textures.barkNormal, 1.0, 5.0, false);
    prepTex(textures.barkRoughness, 1.0, 5.0, false);

    prepTex(textures.groundAlbedo, 10.0, 3.0, true);
    prepTex(textures.groundNormal, 10.0, 3.0, false);
    prepTex(textures.groundRoughness, 10.0, 3.0, false);

    // Worn temple stone path with cracks, moss & reflective puddles
    this.deckMat = new THREE.MeshStandardMaterial({
      map: textures.stoneAlbedo,
      normalMap: textures.stoneNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: textures.stoneRoughness,
      roughness: 1.0,
      metalness: 0.08,
      envMapIntensity: 1.15,
    });

    // Mossy forest floor bank
    this.bankMat = new THREE.MeshStandardMaterial({
      map: textures.groundAlbedo,
      normalMap: textures.groundNormal,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: textures.groundRoughness,
      roughness: 0.96,
      metalness: 0.02,
      color: 0xb8ccb2,
    });

    // Weathered mossy temple curb
    this.curbMat = new THREE.MeshStandardMaterial({
      map: textures.stoneAlbedo,
      normalMap: textures.stoneNormal,
      normalScale: new THREE.Vector2(0.65, 0.65),
      color: 0x869487,
      roughness: 0.86,
      metalness: 0.04,
    });

    // Animated reflective temple pond water shader
    this.pondWaterMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: shaderTime,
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
        varying vec2 vUv;
        void main() {
          vec2 p = vUv - 0.5;
          float r = length(p * vec2(2.0, 2.0));
          float mask = 1.0 - smoothstep(0.76, 1.0, r);
          if (mask < 0.02) discard;
          float ripple1 = sin(vUv.x * 26.0 + uTime * 1.4 + sin(vUv.y * 18.0 - uTime * 0.9) * 1.5);
          float ripple2 = cos(vUv.y * 22.0 - uTime * 1.1 + vUv.x * 14.0);
          float shimmer = smoothstep(0.68, 0.98, (ripple1 * 0.5 + ripple2 * 0.5) * 0.5 + 0.5);
          vec3 deepWater = vec3(0.08, 0.24, 0.22);
          vec3 skyReflect = vec3(0.46, 0.62, 0.52);
          vec3 sunGlint = vec3(1.0, 0.86, 0.58);
          vec3 col = mix(deepWater, skyReflect, 0.35 + (1.0 - r) * 0.22);
          col = mix(col, sunGlint, shimmer * 0.42);
          gl_FragColor = vec4(col, 0.88 * mask);
        }
      `,
    });

    const col = new THREE.Color();

    // -----------------------------------------------------------------
    // 1. REAL SEGMENTED BAMBOO STALKS (LOD0 Near + LOD1 Far)
    // -----------------------------------------------------------------
    const addWindSway = (mat: THREE.MeshStandardMaterial, key: string, maxH: number, amp: number) => {
      mat.customProgramCacheKey = () => key;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = shaderTime;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime;')
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            float hFactor = clamp(position.y / ${maxH.toFixed(1)}, 0.0, 1.0);
            float sway = sin(uTime * 1.35 + instanceMatrix[3][2] * 0.16 + instanceMatrix[3][0] * 0.28) * ${amp.toFixed(2)} * hFactor * hFactor;
            transformed.x += sway;
            transformed.z += sway * 0.35;`,
          );
      };
    };

    const bambooNearMat = new THREE.MeshStandardMaterial({
      map: textures.barkAlbedo,
      normalMap: textures.barkNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: textures.barkRoughness,
      color: 0x9ac488,
      roughness: 0.58,
      metalness: 0.02,
    });
    addWindSway(bambooNearMat, 'bamboo_lod0_sway_v1', 15.5, 0.26);
    attachOcclusionFade(bambooNearMat, occUniforms, 'bamboo_lod0');

    const bambooFarMat = new THREE.MeshStandardMaterial({
      map: textures.barkAlbedo,
      color: 0x6f9968,
      roughness: 0.72,
    });
    addWindSway(bambooFarMat, 'bamboo_lod1_sway_v1', 15.5, 0.22);

    const lod0Geo = createSegmentedBambooGeometry();
    this.bambooLod0Max = 156;
    this.bambooLod0 = new THREE.InstancedMesh(lod0Geo, bambooNearMat, this.bambooLod0Max);
    this.bambooLod0.frustumCulled = false;
    this.bambooLod0.castShadow = true;
    this.bambooLod0.receiveShadow = false;

    for (let i = 0; i < this.bambooLod0Max; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      // Organic clustered groves along near banks (5.4m .. 11.8m from center)
      const cluster = i % 3;
      const depthOff = (i % 5) * 1.15 + cluster * 0.35;
      const x = side * (trackWidth * 0.5 + 1.55 + depthOff + ((i * 37) % 10) * 0.18);
      const z = 16 - (i / this.bambooLod0Max) * totalSpan;
      const sy = 0.78 + ((i * 19) % 10) * 0.065;
      const sr = 0.76 + ((i * 13) % 7) * 0.08;
      this.dummy.position.set(x, -0.8, z);
      this.dummy.rotation.set(((i % 7) - 3) * 0.028, (i * 1.3) % (Math.PI * 2), side * (0.02 + (i % 4) * 0.015));
      this.dummy.scale.set(sr, sy, sr);
      this.dummy.updateMatrix();
      this.bambooLod0.setMatrixAt(i, this.dummy.matrix);
      this.bambooLod0Base.push(this.dummy.matrix.clone());
      this.bambooLod0Z.push(z);
      col.setHSL(0.28 + ((i * 7) % 6) * 0.014, 0.38, 0.38 + ((i * 11) % 6) * 0.045);
      this.bambooLod0.setColorAt(i, col);
    }
    this.bambooLod0.instanceMatrix.needsUpdate = true;
    if (this.bambooLod0.instanceColor) this.bambooLod0.instanceColor.needsUpdate = true;
    this.group.add(this.bambooLod0);

    const lod1Geo = createFarBambooGeometry();
    this.bambooLod1Max = 116;
    this.bambooLod1 = new THREE.InstancedMesh(lod1Geo, bambooFarMat, this.bambooLod1Max);
    this.bambooLod1.frustumCulled = false;
    for (let i = 0; i < this.bambooLod1Max; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (trackWidth * 0.5 + 8.8 + (i % 6) * 2.5 + ((i * 23) % 10) * 0.28);
      const z = 16 - (i / this.bambooLod1Max) * totalSpan;
      const sy = 0.85 + ((i * 17) % 9) * 0.075;
      const sr = 0.9 + ((i * 11) % 6) * 0.08;
      this.dummy.position.set(x, -1.0, z);
      this.dummy.rotation.set(((i % 5) - 2) * 0.03, i * 0.9, side * 0.03);
      this.dummy.scale.set(sr, sy, sr);
      this.dummy.updateMatrix();
      this.bambooLod1.setMatrixAt(i, this.dummy.matrix);
      this.bambooLod1Base.push(this.dummy.matrix.clone());
      this.bambooLod1Z.push(z);
      col.setHSL(0.30 + ((i * 5) % 5) * 0.015, 0.32, 0.32 + ((i * 9) % 5) * 0.04);
      this.bambooLod1.setColorAt(i, col);
    }
    this.bambooLod1.instanceMatrix.needsUpdate = true;
    if (this.bambooLod1.instanceColor) this.bambooLod1.instanceColor.needsUpdate = true;
    this.group.add(this.bambooLod1);

    // -----------------------------------------------------------------
    // 2. THIN BAMBOO LEAF CLUSTERS (Replacing round blob canopies!)
    // -----------------------------------------------------------------
    const leafSprayGeo = createBambooLeafSprayGeometry();
    const leafSprayMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    leafSprayMat.customProgramCacheKey = () => 'bamboo_leaf_flutter_v1';
    leafSprayMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = shaderTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float tip = clamp(length(position.xz), 0.0, 1.4);
          float flutter = sin(uTime * 2.6 + instanceMatrix[3][2] * 0.35 + instanceMatrix[3][0] * 0.4 + position.x * 3.0) * 0.11 * tip;
          transformed.y += flutter;
          transformed.x += flutter * 0.6;`,
        );
    };
    attachOcclusionFade(leafSprayMat, occUniforms, 'bamboo_leaves');

    this.leafSprayMax = 210;
    this.leafSprayMesh = new THREE.InstancedMesh(leafSprayGeo, leafSprayMat, this.leafSprayMax);
    this.leafSprayMesh.frustumCulled = false;
    for (let i = 0; i < this.leafSprayMax; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (trackWidth * 0.5 + 1.4 + (i % 6) * 1.9 + ((i * 29) % 7) * 0.25);
      const y = 4.6 + ((i * 19) % 8) * 0.92;
      const z = 16 - (i / this.leafSprayMax) * totalSpan;
      const sc = 0.85 + ((i * 13) % 7) * 0.14;
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(((i % 5) - 2) * 0.12, i * 1.7, ((i % 3) - 1) * 0.15);
      this.dummy.scale.set(sc, sc * 0.9, sc);
      this.dummy.updateMatrix();
      this.leafSprayMesh.setMatrixAt(i, this.dummy.matrix);
      this.leafSprayBase.push(this.dummy.matrix.clone());
      this.leafSprayZ.push(z);
      col.setHSL(0.25 + ((i * 7) % 5) * 0.018, 0.46, 0.46 + ((i * 11) % 5) * 0.055);
      this.leafSprayMesh.setColorAt(i, col);
    }
    this.leafSprayMesh.instanceMatrix.needsUpdate = true;
    if (this.leafSprayMesh.instanceColor) this.leafSprayMesh.instanceColor.needsUpdate = true;
    this.group.add(this.leafSprayMesh);

    // -----------------------------------------------------------------
    // 3. FOREST FERNS (Replacing round blob bushes!)
    // -----------------------------------------------------------------
    const fernGeo = createFernClusterGeometry();
    const fernMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      side: THREE.DoubleSide,
    });
    addWindSway(fernMat, 'bamboo_fern_sway_v1', 0.8, 0.07);
    attachOcclusionFade(fernMat, occUniforms, 'bamboo_fern');

    this.fernMax = 132;
    this.fernMesh = new THREE.InstancedMesh(fernGeo, fernMat, this.fernMax);
    this.fernMesh.frustumCulled = false;
    for (let i = 0; i < this.fernMax; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (trackWidth * 0.5 + 1.05 + (i % 5) * 1.45 + ((i * 17) % 5) * 0.18);
      const z = 16 - (i / this.fernMax) * totalSpan;
      const sc = 0.72 + ((i * 11) % 7) * 0.13;
      this.dummy.position.set(x, -0.35, z);
      this.dummy.rotation.set(0, i * 1.4, ((i % 5) - 2) * 0.05);
      this.dummy.scale.set(sc, sc, sc);
      this.dummy.updateMatrix();
      this.fernMesh.setMatrixAt(i, this.dummy.matrix);
      this.fernBase.push(this.dummy.matrix.clone());
      this.fernZ.push(z);
      col.setHSL(0.27 + ((i * 5) % 4) * 0.018, 0.44, 0.44 + ((i * 7) % 5) * 0.045);
      this.fernMesh.setColorAt(i, col);
    }
    this.fernMesh.instanceMatrix.needsUpdate = true;
    if (this.fernMesh.instanceColor) this.fernMesh.instanceColor.needsUpdate = true;
    this.group.add(this.fernMesh);

    // -----------------------------------------------------------------
    // 4. GRASS TUFTS ALONG CURBS & BANKS
    // -----------------------------------------------------------------
    const grassGeo = createGrassTuftGeometry();
    const grassMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.82,
      side: THREE.DoubleSide,
    });
    addWindSway(grassMat, 'bamboo_grass_sway_v1', 0.7, 0.08);

    this.grassMax = 188;
    this.grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, this.grassMax);
    this.grassMesh.frustumCulled = false;
    for (let i = 0; i < this.grassMax; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (trackWidth * 0.5 + 0.62 + (i % 6) * 0.95 + ((i * 13) % 5) * 0.14);
      const z = 16 - (i / this.grassMax) * totalSpan;
      const sc = 0.75 + ((i * 19) % 7) * 0.12;
      this.dummy.position.set(x, -0.35, z);
      this.dummy.rotation.set(0, i * 2.1, 0);
      this.dummy.scale.set(sc, sc * (0.85 + (i % 3) * 0.16), sc);
      this.dummy.updateMatrix();
      this.grassMesh.setMatrixAt(i, this.dummy.matrix);
      this.grassBase.push(this.dummy.matrix.clone());
      this.grassZ.push(z);
      col.setHSL(0.24 + ((i * 3) % 5) * 0.016, 0.42, 0.46 + ((i * 5) % 5) * 0.05);
      this.grassMesh.setColorAt(i, col);
    }
    this.grassMesh.instanceMatrix.needsUpdate = true;
    if (this.grassMesh.instanceColor) this.grassMesh.instanceColor.needsUpdate = true;
    this.group.add(this.grassMesh);

    // -----------------------------------------------------------------
    // 5. MOSSY ROCKS & BOULDERS
    // -----------------------------------------------------------------
    const rockGeo = createMossyRockGeometry();
    const rockMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      normalMap: textures.stoneNormal,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughness: 0.88,
      metalness: 0.03,
    });

    this.rockMax = 92;
    this.rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, this.rockMax);
    this.rockMesh.frustumCulled = false;
    this.rockMesh.receiveShadow = true;
    for (let i = 0; i < this.rockMax; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (trackWidth * 0.5 + 1.3 + (i % 5) * 2.1 + ((i * 23) % 6) * 0.25);
      const z = 16 - (i / this.rockMax) * totalSpan;
      const sc = 0.55 + ((i * 17) % 8) * 0.18;
      this.dummy.position.set(x, -0.45, z);
      this.dummy.rotation.set(((i % 5) - 2) * 0.12, i * 1.3, ((i % 3) - 1) * 0.1);
      this.dummy.scale.set(sc * 1.15, sc * 0.82, sc);
      this.dummy.updateMatrix();
      this.rockMesh.setMatrixAt(i, this.dummy.matrix);
      this.rockBase.push(this.dummy.matrix.clone());
      this.rockZ.push(z);
      col.setScalar(0.82 + ((i * 7) % 5) * 0.06);
      this.rockMesh.setColorAt(i, col);
    }
    this.rockMesh.instanceMatrix.needsUpdate = true;
    if (this.rockMesh.instanceColor) this.rockMesh.instanceColor.needsUpdate = true;
    this.group.add(this.rockMesh);

    // -----------------------------------------------------------------
    // 6. SCATTERED FALLEN LEAVES ON STONE PATH EDGES
    // -----------------------------------------------------------------
    const fLeafGeo = new THREE.PlaneGeometry(0.24, 0.09);
    fLeafGeo.rotateX(-Math.PI / 2);
    const fLeafMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.fallenLeafMax = 136;
    this.fallenLeafMesh = new THREE.InstancedMesh(fLeafGeo, fLeafMat, this.fallenLeafMax);
    this.fallenLeafMesh.frustumCulled = false;
    for (let i = 0; i < this.fallenLeafMax; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      // Keep leaves mostly near outer edges of the stone walkway so lanes stay crisp
      const edgeDist = trackWidth * 0.5 - 0.25 - ((i * 19) % 10) * 0.14;
      const x = side * edgeDist;
      const z = 16 - (i / this.fallenLeafMax) * totalSpan;
      const sc = 0.75 + ((i * 11) % 6) * 0.14;
      this.dummy.position.set(x, 0.022, z);
      this.dummy.rotation.set(0, i * 1.7, 0);
      this.dummy.scale.set(sc, 1, sc);
      this.dummy.updateMatrix();
      this.fallenLeafMesh.setMatrixAt(i, this.dummy.matrix);
      this.fallenLeafBase.push(this.dummy.matrix.clone());
      this.fallenLeafZ.push(z);
      // Warm amber, dry gold, and fresh olive bamboo leaves
      const palette = [0xc99342, 0xb87630, 0x8ea848, 0x6f8f44, 0xd9b15b];
      col.setHex(palette[i % palette.length]);
      this.fallenLeafMesh.setColorAt(i, col);
    }
    this.fallenLeafMesh.instanceMatrix.needsUpdate = true;
    if (this.fallenLeafMesh.instanceColor) this.fallenLeafMesh.instanceColor.needsUpdate = true;
    this.group.add(this.fallenLeafMesh);

    // -----------------------------------------------------------------
    // 7. CINEMATIC LIGHT RAYS (Volumetric-style Sunbeams through Bamboo)
    // -----------------------------------------------------------------
    const rayGeo = new THREE.PlaneGeometry(3.2, 18.0);
    const rayMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: shaderTime,
        uColor: { value: new THREE.Color(0xffe1a6) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: `
        varying vec2 vUv;
        varying float vViewDist;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vViewDist = -mvPos.z;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        varying vec2 vUv;
        varying float vViewDist;
        void main() {
          float edgeX = sin(vUv.x * 3.14159265);
          edgeX = pow(max(edgeX, 0.0), 1.8);
          float fadeY = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.42, vUv.y);
          float shimmer = 0.82 + 0.18 * sin(uTime * 0.9 + vUv.x * 5.0);
          // Fade out smoothly near camera so sunbeams never wash out Kai
          float camFade = smoothstep(5.5, 16.0, vViewDist) * smoothstep(115.0, 52.0, vViewDist);
          float alpha = edgeX * fadeY * shimmer * camFade * 0.21;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
    this.godRayMax = 28;
    this.godRayMesh = new THREE.InstancedMesh(rayGeo, rayMat, this.godRayMax);
    this.godRayMesh.frustumCulled = false;
    for (let i = 0; i < this.godRayMax; i++) {
      // Slanted diagonally from warm low right-side sun across the bamboo grove
      const x = -6.5 + (i % 5) * 4.2 + ((i * 7) % 3) * 0.9;
      const y = 6.6 + (i % 3) * 1.1;
      const z = 12 - (i / this.godRayMax) * totalSpan;
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0.08, -0.22 + (i % 3) * 0.12, -0.52);
      this.dummy.scale.set(0.85 + (i % 4) * 0.28, 1.0, 1.0);
      this.dummy.updateMatrix();
      this.godRayMesh.setMatrixAt(i, this.dummy.matrix);
      this.godRayBase.push(this.dummy.matrix.clone());
      this.godRayZ.push(z);
    }
    this.godRayMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.godRayMesh);

    // -----------------------------------------------------------------
    // 8. LAYERED VALLEY MIST / LOW FOG WISPS
    // -----------------------------------------------------------------
    const mistGeo = new THREE.PlaneGeometry(11.5, 4.2);
    const mistMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: shaderTime,
        uColor: { value: new THREE.Color(0xe6efe0) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
        varying vec2 vUv;
        varying float vViewDist;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vViewDist = -mvPos.z;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        varying vec2 vUv;
        varying float vViewDist;
        void main() {
          float d = length((vUv - 0.5) * vec2(2.0, 2.2));
          float soft = 1.0 - smoothstep(0.15, 1.0, d);
          float drift = 0.8 + 0.2 * sin(vUv.x * 6.0 + uTime * 0.5);
          float camFade = smoothstep(8.0, 22.0, vViewDist);
          float alpha = soft * drift * camFade * 0.18;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
    this.valleyMistMax = 32;
    this.valleyMistMesh = new THREE.InstancedMesh(mistGeo, mistMat, this.valleyMistMax);
    this.valleyMistMesh.frustumCulled = false;
    for (let i = 0; i < this.valleyMistMax; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (trackWidth * 0.5 + 5.5 + (i % 4) * 5.2);
      const y = 0.8 + (i % 3) * 0.9;
      const z = 12 - (i / this.valleyMistMax) * totalSpan;
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(-0.25, side * 0.18, 0);
      this.dummy.scale.set(0.9 + (i % 4) * 0.35, 0.85 + (i % 3) * 0.25, 1);
      this.dummy.updateMatrix();
      this.valleyMistMesh.setMatrixAt(i, this.dummy.matrix);
      this.valleyMistBase.push(this.dummy.matrix.clone());
      this.valleyMistZ.push(z);
    }
    this.valleyMistMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.valleyMistMesh);

    // -----------------------------------------------------------------
    // 9. DISTANT LAYERED MISTY MOUNTAINS (Bamboo Temple Silhouette Range)
    // -----------------------------------------------------------------
    const mtnGeo = createRidgedMountainGeometry();
    const mtnMat = new THREE.MeshStandardMaterial({
      color: 0x62807a,
      roughness: 0.96,
      flatShading: true,
    });
    const mtnCount = 28;
    this.distantMtnMesh = new THREE.InstancedMesh(mtnGeo, mtnMat, mtnCount);
    this.distantMtnMesh.frustumCulled = false;
    for (let i = 0; i < mtnCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const band = i % 2; // 0 = mid-distant range, 1 = far tall hazy peaks
      const x = side * (74 + band * 34 + ((i * 17) % 4) * 6);
      const z = 24 - (i / mtnCount) * (totalSpan + 80);
      const sx = (0.85 + ((i * 13) % 4) * 0.14) * (band === 1 ? 1.32 : 1.0);
      const sy = (0.78 + ((i * 19) % 5) * 0.16) * (band === 1 ? 1.42 : 0.95);
      this.dummy.position.set(x, -6.5, z);
      this.dummy.rotation.set(0, i * 1.25, 0);
      this.dummy.scale.set(sx, sy, sx);
      this.dummy.updateMatrix();
      this.distantMtnMesh.setMatrixAt(i, this.dummy.matrix);
      this.distantMtnBase.push(this.dummy.matrix.clone());
      this.distantMtnZ.push(z);
      // Atmospheric depth tinting: far peaks slightly lighter & warmer misty teal
      col.setHSL(0.45 + (band * 0.03), 0.18 - band * 0.05, 0.36 + band * 0.12 + ((i * 5) % 4) * 0.025);
      this.distantMtnMesh.setColorAt(i, col);
    }
    this.distantMtnMesh.instanceMatrix.needsUpdate = true;
    if (this.distantMtnMesh.instanceColor) this.distantMtnMesh.instanceColor.needsUpdate = true;
    this.group.add(this.distantMtnMesh);

    this.setGraphicsQuality('high');
  }

  /** Returns the next randomized Bamboo Temple road section without immediate repeats. */
  nextRandomSection(): BambooSectionType {
    if (this.sectionBag.length === 0) {
      this.sectionBag = [...BAMBOO_SECTION_TYPES];
      for (let i = this.sectionBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = this.sectionBag[i];
        this.sectionBag[i] = this.sectionBag[j];
        this.sectionBag[j] = tmp;
      }
      if (this.lastSection && this.sectionBag[this.sectionBag.length - 1] === this.lastSection) {
        const swapIdx = 0;
        const tmp = this.sectionBag[swapIdx];
        this.sectionBag[swapIdx] = this.sectionBag[this.sectionBag.length - 1];
        this.sectionBag[this.sectionBag.length - 1] = tmp;
      }
    }
    const next = this.sectionBag.pop()!;
    this.lastSection = next;
    return next;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  setGraphicsQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    const isHigh = quality === 'high';

    // Scale foliage & detail density via InstancedMesh.count (zero reallocation!)
    this.bambooLod0.count = isHigh ? this.bambooLod0Max : Math.floor(this.bambooLod0Max * 0.48);
    this.bambooLod1.count = isHigh ? this.bambooLod1Max : Math.floor(this.bambooLod1Max * 0.45);
    this.leafSprayMesh.count = isHigh ? this.leafSprayMax : Math.floor(this.leafSprayMax * 0.46);
    this.fernMesh.count = isHigh ? this.fernMax : Math.floor(this.fernMax * 0.44);
    this.grassMesh.count = isHigh ? this.grassMax : Math.floor(this.grassMax * 0.42);
    this.rockMesh.count = isHigh ? this.rockMax : Math.floor(this.rockMax * 0.50);
    this.fallenLeafMesh.count = isHigh ? this.fallenLeafMax : Math.floor(this.fallenLeafMax * 0.40);

    // Light rays & valley mist toggle cleanly on Low/High
    this.godRayMesh.visible = isHigh;
    this.valleyMistMesh.visible = isHigh;

    // Shadow casting & PBR normal/reflection detail
    this.bambooLod0.castShadow = isHigh;
    this.deckMat.normalScale.set(isHigh ? 0.85 : 0.25, isHigh ? 0.85 : 0.25);
    this.deckMat.envMapIntensity = isHigh ? 1.15 : 0.25;
    this.bankMat.normalScale.set(isHigh ? 0.70 : 0.20, isHigh ? 0.70 : 0.20);
  }

  getGraphicsQuality(): GraphicsQuality {
    return this.quality;
  }

  resetPositions(centerZ = 0): void {
    this.sectionBag = [];
    this.lastSection = null;
    const resetArr = (arr: number[], base: THREE.Matrix4[], mesh: THREE.InstancedMesh, extraSpan = 0) => {
      for (let i = 0; i < arr.length; i++) {
        arr[i] = centerZ + 16 - (i / arr.length) * (this.totalSpan + extraSpan);
        base[i].elements[14] = arr[i];
        mesh.setMatrixAt(i, base[i]);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };
    resetArr(this.bambooLod0Z, this.bambooLod0Base, this.bambooLod0);
    resetArr(this.bambooLod1Z, this.bambooLod1Base, this.bambooLod1);
    resetArr(this.leafSprayZ, this.leafSprayBase, this.leafSprayMesh);
    resetArr(this.fernZ, this.fernBase, this.fernMesh);
    resetArr(this.grassZ, this.grassBase, this.grassMesh);
    resetArr(this.rockZ, this.rockBase, this.rockMesh);
    resetArr(this.fallenLeafZ, this.fallenLeafBase, this.fallenLeafMesh);
    resetArr(this.godRayZ, this.godRayBase, this.godRayMesh);
    resetArr(this.valleyMistZ, this.valleyMistBase, this.valleyMistMesh);
    resetArr(this.distantMtnZ, this.distantMtnBase, this.distantMtnMesh, 80);
  }

  recycle(kaiZ: number): void {
    if (!this.group.visible) return;
    const span = this.totalSpan;
    const stepArr = (arr: number[], base: THREE.Matrix4[], mesh: THREE.InstancedMesh, extraSpan = 0) => {
      if (!mesh.visible) return;
      let dirty = false;
      const activeCount = mesh.count;
      for (let i = 0; i < activeCount; i++) {
        if (arr[i] > kaiZ + 18) {
          arr[i] -= span + extraSpan;
          base[i].elements[14] = arr[i];
          mesh.setMatrixAt(i, base[i]);
          dirty = true;
        }
      }
      if (dirty) mesh.instanceMatrix.needsUpdate = true;
    };

    stepArr(this.bambooLod0Z, this.bambooLod0Base, this.bambooLod0);
    stepArr(this.bambooLod1Z, this.bambooLod1Base, this.bambooLod1);
    stepArr(this.leafSprayZ, this.leafSprayBase, this.leafSprayMesh);
    stepArr(this.fernZ, this.fernBase, this.fernMesh);
    stepArr(this.grassZ, this.grassBase, this.grassMesh);
    stepArr(this.rockZ, this.rockBase, this.rockMesh);
    stepArr(this.fallenLeafZ, this.fallenLeafBase, this.fallenLeafMesh);
    stepArr(this.godRayZ, this.godRayBase, this.godRayMesh);
    stepArr(this.valleyMistZ, this.valleyMistBase, this.valleyMistMesh);
    stepArr(this.distantMtnZ, this.distantMtnBase, this.distantMtnMesh, 80);
  }
}
