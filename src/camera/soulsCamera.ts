import * as THREE from 'three';
import type { CombatTuning } from '../combat/tuning.ts';

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

/**
 * Pulled-back third-person Souls camera with smooth orbit, target lock-on framing,
 * dynamic close-range pull-back so towering boss windups remain visible, and decaying trauma shake.
 */
export class SoulsCamera {
  readonly camera: THREE.PerspectiveCamera;
  yaw = 0; // behind Kurbads (+Z), looking forward (-Z toward shrines & gate)
  pitch = 0.17;

  private currentPos = new THREE.Vector3(0, 3.2, 29);
  private currentLookAt = new THREE.Vector3(0, 1.88, 22);
  private trauma = 0;
  private fovPunch = 0;
  private currentFov = 54;
  private verticalDip = 0;
  private readonly dipLookTarget = new THREE.Vector3();

  constructor(aspect: number, fov = 54) {
    this.camera = new THREE.PerspectiveCamera(fov, aspect, 0.15, 140);
    this.currentFov = fov;
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  addTrauma(amount: number): void {
    this.trauma = Math.min(1.0, this.trauma + amount);
  }

  addFovPunch(delta: number): void {
    this.fovPunch = THREE.MathUtils.clamp(this.fovPunch + delta, -6.5, 8);
  }

  addVerticalDip(amount: number): void {
    this.verticalDip = THREE.MathUtils.clamp(this.verticalDip + amount, -0.65, 0.25);
  }

  reset(playerPos: THREE.Vector3): void {
    this.yaw = 0;
    this.pitch = 0.17;
    this.trauma = 0;
    this.fovPunch = 0;
    this.verticalDip = 0;
    this.currentPos.set(playerPos.x, playerPos.y + 2.3, playerPos.z + 5.2);
    this.currentLookAt.set(playerPos.x, playerPos.y + 1.88, playerPos.z - 2.0);
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    bossPos: THREE.Vector3,
    lockedOn: boolean,
    lookDeltaX: number,
    lookDeltaY: number,
    tuning: CombatTuning,
    isSprinting = false,
    inHitstop = false,
    cinematicMode?: { mode: 'player_death' | 'boss_death'; focusPos: THREE.Vector3 },
  ): void {
    if (!inHitstop) {
      this.fovPunch = THREE.MathUtils.lerp(this.fovPunch, 0, 1 - Math.exp(-7.8 * dt));
    }
    const desiredFov = tuning.cameraFov + (isSprinting ? 6.0 : 0) + this.fovPunch;
    this.currentFov = THREE.MathUtils.lerp(this.currentFov, desiredFov, 1 - Math.exp(-10 * dt));
    if (Math.abs(this.camera.fov - this.currentFov) > 0.02) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    let targetDistance = tuning.cameraDistance;
    const targetLookAt = new THREE.Vector3();

    if (cinematicMode?.mode === 'player_death') {
      this.yaw += dt * 0.22;
      this.pitch = THREE.MathUtils.lerp(this.pitch, 0.26, 1 - Math.exp(-3.5 * dt));
      targetDistance += 0.8;
      targetLookAt.set(
        cinematicMode.focusPos.x,
        cinematicMode.focusPos.y + 0.75,
        cinematicMode.focusPos.z,
      );
    } else if (cinematicMode?.mode === 'boss_death') {
      const toBossX = cinematicMode.focusPos.x - playerPos.x;
      const toBossZ = cinematicMode.focusPos.z - playerPos.z;
      const desiredYaw = Math.atan2(toBossX, toBossZ) + Math.PI;
      this.yaw = dampAngle(this.yaw, desiredYaw, 3.2, dt);
      this.pitch = THREE.MathUtils.lerp(this.pitch, 0.24, 1 - Math.exp(-3.5 * dt));
      targetDistance += 2.4;

      const bossCenter = new THREE.Vector3(
        cinematicMode.focusPos.x,
        cinematicMode.focusPos.y + 1.5,
        cinematicMode.focusPos.z,
      );
      const playerShoulder = new THREE.Vector3(playerPos.x, playerPos.y + 1.55, playerPos.z);
      targetLookAt.lerpVectors(playerShoulder, bossCenter, 0.65);
    } else if (lockedOn) {
      // Align camera behind Kurbads looking toward boss chest
      const toBossX = bossPos.x - playerPos.x;
      const toBossZ = bossPos.z - playerPos.z;
      const distToBoss = Math.hypot(toBossX, toBossZ);

      // Desired camera yaw puts camera behind Kurbads (opposite vector from player->boss)
      const desiredYaw = Math.atan2(toBossX, toBossZ) + Math.PI;
      this.yaw = dampAngle(this.yaw, desiredYaw, 5.8, dt);

      // Dynamic pull-back against the 5.5m colossus Trīsgalvis so overhead flail coils & drops stay framed
      const closeFactor = THREE.MathUtils.clamp(1 - (distToBoss - 4.0) / 8.5, 0, 1);
      targetDistance += closeFactor * 2.2;
      const desiredPitch = 0.14 + closeFactor * 0.12;
      this.pitch = THREE.MathUtils.lerp(this.pitch, desiredPitch, 1 - Math.exp(-6 * dt));

      const bossChest = new THREE.Vector3(bossPos.x, bossPos.y + 2.75, bossPos.z);
      const playerShoulder = new THREE.Vector3(playerPos.x, playerPos.y + 1.75, playerPos.z);
      targetLookAt.lerpVectors(playerShoulder, bossChest, 0.52);
    } else {
      this.yaw -= lookDeltaX;
      this.pitch = THREE.MathUtils.clamp(this.pitch + lookDeltaY, -0.22, 0.85);
      targetLookAt.set(playerPos.x, playerPos.y + 1.88, playerPos.z);
    }

    const cosP = Math.cos(this.pitch);
    const sinP = Math.sin(this.pitch);
    const desiredPos = new THREE.Vector3(
      playerPos.x + Math.sin(this.yaw) * cosP * targetDistance,
      playerPos.y + tuning.cameraHeight * 0.45 + sinP * targetDistance,
      playerPos.z + Math.cos(this.yaw) * cosP * targetDistance,
    );

    // Clamp above ground plane
    if (desiredPos.y < 0.65) desiredPos.y = 0.65;

    const posAlpha = 1 - Math.exp(-22 * dt);
    const lookAlpha = 1 - Math.exp(-20 * dt);
    this.currentPos.lerp(desiredPos, posAlpha);
    this.currentLookAt.lerp(targetLookAt, lookAlpha);

    // Apply decaying trauma shake & vertical slam dip (hold dip depth during hitstop)
    if (!inHitstop) {
      this.verticalDip = THREE.MathUtils.lerp(this.verticalDip, 0, 1 - Math.exp(-6.2 * dt));
    }
    this.camera.position.copy(this.currentPos);
    this.camera.position.y += this.verticalDip;
    if (this.trauma > 0.001) {
      const shake = this.trauma * this.trauma * 0.32;
      const t = performance.now() * 0.045;
      this.camera.position.x += Math.sin(t * 1.7) * shake;
      this.camera.position.y += Math.cos(t * 2.3) * shake * 0.8;
      this.trauma = Math.max(0, this.trauma - dt * 2.6);
    }

    this.dipLookTarget.copy(this.currentLookAt);
    this.dipLookTarget.y += this.verticalDip * 0.55;
    this.camera.lookAt(this.dipLookTarget);
  }

  /**
   * Projects a 3D world point to normalized [0..width, 0..height] screen coordinates for the lock-on reticle.
   */
  projectToScreen(
    worldPos: THREE.Vector3,
    width: number,
    height: number,
  ): { x: number; y: number; visible: boolean } {
    const p = worldPos.clone().project(this.camera);
    const visible = p.z > -1 && p.z < 1;
    return {
      x: (p.x * 0.5 + 0.5) * width,
      y: (-p.y * 0.5 + 0.5) * height,
      visible,
    };
  }
}
