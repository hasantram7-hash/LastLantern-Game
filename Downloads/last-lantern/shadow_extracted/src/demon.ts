import * as THREE from 'three';

/**
 * ShadowDemon chaser positioned strictly along the camera's bottom edge so it NEVER covers Kai or the path.
 * - Normal ('far'): small, tucked mostly off-screen at the very bottom edge (~8% viewport height peeking).
 * - Stumble ('close'): creeps slightly up along the bottom edge for 2 seconds (~17% viewport height, still below Kai's feet).
 * - Game Over ('caught'): lunges closer when Kai falls.
 */
export class ShadowDemon {
  readonly group = new THREE.Group();
  private modelRoot = new THREE.Group();
  private torso?: THREE.Object3D;
  private jaw?: THREE.Object3D;
  private armL?: THREE.Object3D;
  private armR?: THREE.Object3D;

  private phase = 0;
  private mode: 'hidden' | 'far' | 'close' | 'caught' = 'hidden';
  private surgeFactor = 0; // 0 = mostly off-screen bottom edge, 1 = 2s stumble closer, 2 = caught
  private flameLevel = 0.85; // 1 = bright flame (demon far), 0 = weak flame (demon creeps closer)
  private smoothXOffset = 0;

  // Reusable scratch vectors (zero per-frame GC)
  private camForward = new THREE.Vector3();
  private camRight = new THREE.Vector3();
  private camUp = new THREE.Vector3();

  constructor(gltfScene: THREE.Group) {
    this.group.name = 'ShadowDemon';
    // Blender -Y exported to +Z; rotate PI around Y so demon faces forward (-Z) toward Kai
    this.modelRoot.rotation.y = Math.PI;
    // Compact chaser scale so it fits cleanly along the bottom edge of the viewport
    this.modelRoot.scale.setScalar(0.32);
    this.modelRoot.add(gltfScene);
    this.group.add(this.modelRoot);

    gltfScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.frustumCulled = false;
      }
      if (obj.name === 'DemonTorso') this.torso = obj;
      if (obj.name === 'DemonJaw') this.jaw = obj;
      if (obj.name === 'DemonArmL') this.armL = obj;
      if (obj.name === 'DemonArmR') this.armR = obj;
    });
  }

  reset(): void {
    this.mode = 'far';
    this.surgeFactor = 0;
    this.flameLevel = 0.85;
    this.smoothXOffset = 0;
    this.group.visible = true;
  }

  setFlameLevel(level: number): void {
    this.flameLevel = THREE.MathUtils.clamp(level, 0, 1);
  }

  setMode(mode: 'hidden' | 'far' | 'close' | 'caught'): void {
    this.mode = mode;
    this.group.visible = mode !== 'hidden';
  }

  update(dt: number, camera: THREE.PerspectiveCamera, kaiX: number, speed: number): void {
    if (!this.group.visible) return;
    this.phase += dt * (4.8 + speed * 0.14);

    // Weak flame brings demon slightly closer along the bottom edge; bright flame keeps it far away
    const lowFlameCreep = this.mode === 'far' ? (1 - this.flameLevel) * 0.42 : 0;
    const targetSurge = this.mode === 'caught' ? 1.85 : this.mode === 'close' ? 1.0 : lowFlameCreep;
    const lerpRate = targetSurge > this.surgeFactor ? 7.5 : 3.2;
    this.surgeFactor = THREE.MathUtils.lerp(this.surgeFactor, targetSurge, Math.min(1, dt * lerpRate));

    // Anchor demon to camera bottom frustum edge so it is mathematically impossible to cover Kai or the path
    camera.updateMatrixWorld();
    this.camForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    this.camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    this.camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);

    const depth = 3.25;
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * depth;

    const modelScale = 0.28 + Math.min(this.surgeFactor, 1.5) * 0.05;
    this.modelRoot.scale.setScalar(modelScale);
    const modelHeight = 4.5 * modelScale;

    const peekFraction = 0.10 + this.surgeFactor * 0.20; // strictly stays at bottom edge, below Kai's feet!
    const bob = Math.sin(this.phase) * 0.035;
    const upOffset = -halfH - modelHeight + halfH * peekFraction + bob;

    // Gently track Kai's lateral lane offset without blocking center sightline
    const targetLateral = THREE.MathUtils.clamp(kaiX * 0.16, -0.55, 0.55);
    this.smoothXOffset = THREE.MathUtils.lerp(this.smoothXOffset, targetLateral, Math.min(1, dt * 5.0));

    this.group.position
      .copy(camera.position)
      .addScaledVector(this.camForward, depth)
      .addScaledVector(this.camUp, upOffset)
      .addScaledVector(this.camRight, this.smoothXOffset);

    // Orient demon upright facing away from camera down the track
    this.group.quaternion.copy(camera.quaternion);
    this.modelRoot.rotation.set(-0.18, Math.PI, 0);

    if (this.torso) {
      this.torso.rotation.x = 0.24 + Math.sin(this.phase * 0.5) * 0.06;
      this.torso.rotation.z = Math.sin(this.phase * 0.7) * 0.07;
    }
    if (this.jaw) {
      this.jaw.rotation.x = 0.16 + Math.abs(Math.sin(this.phase * 1.15)) * (0.22 + Math.min(this.surgeFactor, 1) * 0.25);
    }
    const reach = 0.15 + Math.min(this.surgeFactor, 1.2) * 0.45;
    if (this.armL) {
      this.armL.rotation.x = -reach + Math.sin(this.phase) * 0.28;
      this.armL.rotation.z = 0.18;
    }
    if (this.armR) {
      this.armR.rotation.x = -reach - Math.sin(this.phase) * 0.28;
      this.armR.rotation.z = -0.18;
    }
  }
}
