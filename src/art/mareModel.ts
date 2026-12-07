import * as THREE from 'three';
import { normalizeAngle } from '../combat/combatMath.ts';

export interface MareRig {
  root: THREE.Group;
  body: THREE.Group;
  neckGroup: THREE.Group;
  legs: THREE.Group[];
  hindHocks: THREE.Group[];
  tail: THREE.Mesh;
  hooves: THREE.Mesh[];
  materials: THREE.MeshStandardMaterial[];
}

export interface MareAssistCallbacks {
  onFrontPlant?: (pos: THREE.Vector3) => void;
  onKickImpact: (impactPos: THREE.Vector3, kickDir: THREE.Vector3) => void;
  onFinish: () => void;
}

const MARE_SCALE = 1.32;

const _dir = new THREE.Vector3();
const _side = new THREE.Vector3();
const _ctrl = new THREE.Vector3();
const _tangent = new THREE.Vector3();
const _kickDir = new THREE.Vector3();

function easeOutCubic(x: number): number {
  const t = THREE.MathUtils.clamp(x, 0, 1);
  return 1 - (1 - t) * (1 - t) * (1 - t);
}

function easeInOutCubic(x: number): number {
  const t = THREE.MathUtils.clamp(x, 0, 1);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeInQuad(x: number): number {
  const t = THREE.MathUtils.clamp(x, 0, 1);
  return t * t;
}

export function createMareRig(): MareRig {
  const coatMat = new THREE.MeshStandardMaterial({
    color: 0xd9e4ec,
    emissive: 0x45657d,
    emissiveIntensity: 0.65,
    transparent: true,
    opacity: 0.86,
    roughness: 0.5,
    flatShading: true,
  });

  const maneMat = new THREE.MeshStandardMaterial({
    color: 0xffdf99,
    emissive: 0xffa833,
    emissiveIntensity: 1.1,
    transparent: true,
    opacity: 0.9,
    roughness: 0.4,
    flatShading: true,
  });

  const hoofMat = new THREE.MeshStandardMaterial({
    color: 0xffb347,
    emissive: 0xff5a1f,
    emissiveIntensity: 2.2,
    transparent: true,
    opacity: 0.95,
    flatShading: true,
  });

  const root = new THREE.Group();
  root.scale.setScalar(MARE_SCALE);
  root.visible = false;

  const body = new THREE.Group();
  body.position.y = 1.21;
  root.add(body);

  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 1.38), coatMat);
  body.add(barrel);

  const neckGroup = new THREE.Group();
  neckGroup.position.set(0, 0.34, 0.48);
  body.add(neckGroup);

  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.72, 0.36), coatMat);
  neck.position.set(0, 0.08, 0.08);
  neck.rotation.x = 0.55;
  neckGroup.add(neck);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.42), coatMat);
  head.position.set(0, 0.38, 0.3);
  head.rotation.x = 0.38;
  neckGroup.add(head);

  const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.18, 0.26), coatMat);
  muzzle.position.set(0, 0.27, 0.54);
  muzzle.rotation.x = 0.42;
  neckGroup.add(muzzle);

  for (const earSide of [-1, 1] as const) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.18, 4), coatMat);
    ear.position.set(earSide * 0.08, 0.56, 0.16);
    ear.rotation.x = -0.15;
    ear.rotation.z = -earSide * 0.18;
    neckGroup.add(ear);
  }

  const mane = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.2), maneMat);
  mane.position.set(0, 0.16, -0.06);
  mane.rotation.x = 0.55;
  neckGroup.add(mane);

  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.85, 5), maneMat);
  tail.position.set(0, 0.08, -0.82);
  tail.rotation.x = -1.1;
  body.add(tail);

  const legs: THREE.Group[] = [];
  const hindHocks: THREE.Group[] = [];
  const hooves: THREE.Mesh[] = [];
  const legOffsets: [number, number, boolean][] = [
    [-0.2, 0.5, false],
    [0.2, 0.5, false],
    [-0.2, -0.5, true],
    [0.2, -0.5, true],
  ];

  for (const [lx, lz, isHind] of legOffsets) {
    const legGroup = new THREE.Group();
    legGroup.position.set(lx, -0.2, lz);
    body.add(legGroup);

    if (!isHind) {
      const legMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.055, 0.96, 5), coatMat);
      legMesh.position.y = -0.48;
      legGroup.add(legMesh);

      const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.14, 5), hoofMat);
      hoof.position.y = -0.94;
      legGroup.add(hoof);

      hooves.push(hoof);
    } else {
      const upperLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.066, 0.48, 5), coatMat);
      upperLeg.position.y = -0.24;
      legGroup.add(upperLeg);

      const hock = new THREE.Group();
      hock.position.set(0, -0.48, 0);
      legGroup.add(hock);

      const lowerLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.052, 0.48, 5), coatMat);
      lowerLeg.position.y = -0.24;
      hock.add(lowerLeg);

      const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.14, 5), hoofMat);
      hoof.position.y = -0.46;
      hock.add(hoof);

      hindHocks.push(hock);
      hooves.push(hoof);
    }

    legs.push(legGroup);
  }

  return {
    root,
    body,
    neckGroup,
    legs,
    hindHocks,
    tail,
    hooves,
    materials: [coatMat, maneMat, hoofMat],
  };
}

/**
 * Manages Mother Mare's 2.02s flanking gallop-in -> front-leg handstand -> explosive hind-leg
 * head kick -> landing -> gallop exit into mist.
 */
export class MareAssistSequence {
  active = false;
  private elapsed = 0;
  private readonly gallopEnd = 0.6;
  private readonly plantEnd = 0.86;
  private readonly kickTime = 0.93;
  private readonly holdEnd = 1.12;
  private readonly landEnd = 1.32;
  private readonly duration = 2.02;

  private planted = false;
  private kickLocked = false;
  private kicked = false;

  private startPos = new THREE.Vector3();
  private kickSpot = new THREE.Vector3();
  private exitPos = new THREE.Vector3();
  private targetHead = new THREE.Vector3();
  private approachDir = new THREE.Vector3(0, 0, -1);

  private lockedFacingAway = 0;
  private lockedHandstandPitch = 1.0;
  private lockedPeakHindHipX = 1.16;
  private lockedMaxVaultLift = 0;
  private lockedTargetHead = new THREE.Vector3();

  constructor(private readonly rig: MareRig) {}

  trigger(playerPos: THREE.Vector3, bossPos: THREE.Vector3): boolean {
    if (this.active) return false;
    this.active = true;
    this.elapsed = 0;
    this.planted = false;
    this.kickLocked = false;
    this.kicked = false;

    _dir.subVectors(bossPos, playerPos).setY(0);
    if (_dir.lengthSq() < 0.01) {
      _dir.set(0, 0, -1);
    }
    _dir.normalize();
    _side.set(-_dir.z, 0, _dir.x);

    // Approach from a 3/4 left-front flank so Mare's handstand silhouette reads clearly without
    // spawning inside the camera behind Kurbads.
    this.approachDir
      .set(_side.x * 0.78 + _dir.x * 0.62, 0, _side.z * 0.78 + _dir.z * 0.62)
      .normalize();

    this.startPos
      .set(bossPos.x, 0, bossPos.z)
      .addScaledVector(this.approachDir, -7.8)
      .addScaledVector(_side, 1.1);
    this.kickSpot.set(bossPos.x, 0, bossPos.z).addScaledVector(this.approachDir, -1.65);
    this.exitPos
      .set(bossPos.x, 0, bossPos.z)
      .addScaledVector(this.approachDir, -9.2)
      .addScaledVector(_side, -2.4);
    this.targetHead.copy(bossPos).setY(3.2);

    this.rig.root.visible = true;
    this.rig.root.position.copy(this.startPos);
    this.rig.root.rotation.y = Math.atan2(
      this.kickSpot.x - this.startPos.x,
      this.kickSpot.z - this.startPos.z,
    );
    this.rig.body.position.set(0, 1.21, 0);
    this.rig.body.rotation.set(0, 0, 0);
    this.rig.neckGroup.rotation.set(0, 0, 0);
    this.rig.materials[2].emissiveIntensity = 2.2;
    return true;
  }

  private computeHandstandKinematics(headY: number): {
    handstandPitch: number;
    peakHindHipX: number;
    reachHoriz: number;
    maxVaultLift: number;
  } {
    const handstandPitch = THREE.MathUtils.clamp(0.72 + (headY - 2.5) * 0.34, 0.72, 1.32);
    const peakHindHipX = THREE.MathUtils.clamp(1.1 + (headY - 2.5) * 0.08, 1.1, 1.26);
    const alpha = handstandPitch + peakHindHipX;
    const hoofYLocal = 1.01 + Math.sin(handstandPitch) - 1.01 * Math.cos(alpha);
    const hoofZLocal = 0.5 - Math.cos(handstandPitch) - 1.01 * Math.sin(alpha);
    const reachHoriz = Math.max(0.95, -hoofZLocal * MARE_SCALE) + 0.22;
    const maxVaultLift = THREE.MathUtils.clamp(headY - hoofYLocal * MARE_SCALE, 0, 1.05);
    return { handstandPitch, peakHindHipX, reachHoriz, maxVaultLift };
  }

  private applyHandstandBodyPose(bodyRx: number): void {
    const sy = -0.2 * Math.cos(bodyRx) - 0.5 * Math.sin(bodyRx);
    const sz = -0.2 * Math.sin(bodyRx) + 0.5 * Math.cos(bodyRx);
    this.rig.body.position.y = 1.01 - sy;
    this.rig.body.position.z = 0.5 - sz;
    this.rig.body.rotation.x = bodyRx;
    this.rig.neckGroup.rotation.x = -bodyRx * 0.45;
    this.rig.legs[0].rotation.x = -bodyRx;
    this.rig.legs[1].rotation.x = -bodyRx;
  }

  update(
    dt: number,
    _bossPos: THREE.Vector3,
    targetHeadPos: THREE.Vector3,
    callbacks: MareAssistCallbacks,
  ): void {
    if (!this.active) return;

    this.elapsed += dt;

    if (!this.kickLocked) {
      this.targetHead.copy(targetHeadPos);
    }

    const activeHead = this.kickLocked ? this.lockedTargetHead : this.targetHead;
    const kin = this.computeHandstandKinematics(activeHead.y);

    if (!this.kickLocked) {
      this.kickSpot
        .set(activeHead.x, 0, activeHead.z)
        .addScaledVector(this.approachDir, -kin.reachHoriz);
    }

    const facingAway = this.kickLocked
      ? this.lockedFacingAway
      : Math.atan2(activeHead.x - this.kickSpot.x, activeHead.z - this.kickSpot.z) + Math.PI;

    if (this.elapsed < this.gallopEnd) {
      // Phase 1: Curved flanking gallop -> smooth brake & pivot to put hindquarters toward Trīsgalvis
      const k = this.elapsed / this.gallopEnd;
      _side.set(-this.approachDir.z, 0, this.approachDir.x);
      _ctrl.lerpVectors(this.startPos, this.kickSpot, 0.5).addScaledVector(_side, 2.1);

      const omt = 1 - k;
      this.rig.root.position.set(
        omt * omt * this.startPos.x + 2 * omt * k * _ctrl.x + k * k * this.kickSpot.x,
        0,
        omt * omt * this.startPos.z + 2 * omt * k * _ctrl.z + k * k * this.kickSpot.z,
      );

      _tangent.set(
        2 * omt * (_ctrl.x - this.startPos.x) + 2 * k * (this.kickSpot.x - _ctrl.x),
        0,
        2 * omt * (_ctrl.z - this.startPos.z) + 2 * k * (this.kickSpot.z - _ctrl.z),
      );
      const gallopYaw =
        _tangent.lengthSq() > 0.001
          ? Math.atan2(_tangent.x, _tangent.z)
          : Math.atan2(this.kickSpot.x - this.startPos.x, this.kickSpot.z - this.startPos.z);

      const brakeWindow = 0.7;
      const brakeT = k > brakeWindow ? easeInOutCubic((k - brakeWindow) / (1 - brakeWindow)) : 0;
      const strideAmp = 1 - brakeT;

      this.rig.root.rotation.y = gallopYaw + normalizeAngle(facingAway - gallopYaw) * brakeT;
      this.rig.body.position.set(
        0,
        1.21 + Math.abs(Math.sin(k * Math.PI * 3)) * 0.28 * strideAmp,
        0,
      );
      this.rig.body.rotation.x = Math.sin(this.elapsed * 20) * 0.07 * strideAmp;
      this.rig.neckGroup.rotation.x = 0;

      this.rig.legs[0].rotation.x = Math.sin(this.elapsed * 22) * 0.85 * strideAmp;
      this.rig.legs[1].rotation.x = Math.sin(this.elapsed * 22 + 0.55) * 0.85 * strideAmp;
      this.rig.legs[2].rotation.x = -Math.sin(this.elapsed * 22) * 0.85 * strideAmp;
      this.rig.legs[3].rotation.x = -Math.sin(this.elapsed * 22 + 0.55) * 0.85 * strideAmp;
      this.rig.hindHocks[0].rotation.x = Math.max(0, Math.sin(this.elapsed * 22) * 0.5) * strideAmp;
      this.rig.hindHocks[1].rotation.x =
        Math.max(0, Math.sin(this.elapsed * 22 + 0.55) * 0.5) * strideAmp;
      this.rig.tail.rotation.x = -1.1 + Math.sin(this.elapsed * 16) * 0.16 * strideAmp;
      this.rig.materials[2].emissiveIntensity = 2.2;
    } else if (this.elapsed < this.plantEnd) {
      // Phase 2: Plant front hooves flush on stone, rise into handstand, tuck hocks forward under belly
      this.rig.root.position.copy(this.kickSpot);
      this.rig.root.rotation.y = facingAway;

      if (!this.planted) {
        this.planted = true;
        callbacks.onFrontPlant?.(this.rig.root.position.clone());
      }

      const windT = (this.elapsed - this.gallopEnd) / (this.plantEnd - this.gallopEnd);
      const e = easeOutCubic(windT);
      const bodyRx = THREE.MathUtils.lerp(0, kin.handstandPitch, e);

      this.rig.root.position.y = 0;
      this.applyHandstandBodyPose(bodyRx);
      this.rig.legs[2].rotation.x = THREE.MathUtils.lerp(0, -0.35, e);
      this.rig.legs[3].rotation.x = THREE.MathUtils.lerp(0, -0.35, e);
      this.rig.hindHocks[0].rotation.x = THREE.MathUtils.lerp(0, -1.15, e);
      this.rig.hindHocks[1].rotation.x = THREE.MathUtils.lerp(0, -1.15, e);
      this.rig.tail.rotation.x = THREE.MathUtils.lerp(-1.1, -1.75, e);
      this.rig.materials[2].emissiveIntensity = THREE.MathUtils.lerp(2.2, 4.2, e);
    } else if (this.elapsed < this.kickTime) {
      // Phase 3: Lock aim and whip both hind legs out into full extension before impact fires
      if (!this.kickLocked) {
        this.kickLocked = true;
        this.lockedFacingAway = facingAway;
        this.lockedHandstandPitch = kin.handstandPitch;
        this.lockedPeakHindHipX = kin.peakHindHipX;
        this.lockedMaxVaultLift = kin.maxVaultLift;
        this.lockedTargetHead.copy(activeHead);

        const rightX = Math.cos(this.lockedFacingAway);
        const rightZ = -Math.sin(this.lockedFacingAway);
        this.exitPos.set(
          this.kickSpot.x + Math.sin(this.lockedFacingAway) * 8.4 - rightX * 2.2,
          0,
          this.kickSpot.z + Math.cos(this.lockedFacingAway) * 8.4 - rightZ * 2.2,
        );
      }

      const snapT = easeOutCubic((this.elapsed - this.plantEnd) / (this.kickTime - this.plantEnd));
      this.rig.root.position.copy(this.kickSpot);
      this.rig.root.position.y = this.lockedMaxVaultLift * snapT;
      this.rig.root.rotation.y = this.lockedFacingAway;

      this.applyHandstandBodyPose(this.lockedHandstandPitch + 0.06 * snapT);
      this.rig.legs[2].rotation.x = THREE.MathUtils.lerp(-0.35, this.lockedPeakHindHipX, snapT);
      this.rig.legs[3].rotation.x = THREE.MathUtils.lerp(-0.35, this.lockedPeakHindHipX, snapT);
      this.rig.hindHocks[0].rotation.x = THREE.MathUtils.lerp(-1.15, 0, snapT);
      this.rig.hindHocks[1].rotation.x = THREE.MathUtils.lerp(-1.15, 0, snapT);
      this.rig.tail.rotation.x = -1.75;
      this.rig.materials[2].emissiveIntensity = THREE.MathUtils.lerp(4.2, 4.8, snapT);
    } else if (this.elapsed < this.holdEnd) {
      // Phase 4a: Fire kick impact at 100% extension so hitstop freezes the contact frame cleanly
      this.rig.root.position.copy(this.kickSpot);
      this.rig.root.position.y = this.lockedMaxVaultLift;
      this.rig.root.rotation.y = this.lockedFacingAway;

      this.applyHandstandBodyPose(this.lockedHandstandPitch + 0.06);
      this.rig.legs[2].rotation.x = this.lockedPeakHindHipX;
      this.rig.legs[3].rotation.x = this.lockedPeakHindHipX;
      this.rig.hindHocks[0].rotation.x = 0;
      this.rig.hindHocks[1].rotation.x = 0;
      this.rig.tail.rotation.x = -1.75;
      this.rig.materials[2].emissiveIntensity = 4.8;

      if (!this.kicked) {
        this.kicked = true;
        _kickDir.subVectors(this.lockedTargetHead, this.rig.root.position);
        _kickDir.y = Math.max(0.2, _kickDir.y * 0.35);
        if (_kickDir.lengthSq() < 0.001) {
          _kickDir.set(0, 0.25, -1);
        }
        _kickDir.normalize();
        callbacks.onKickImpact(this.lockedTargetHead.clone(), _kickDir.clone());
      } else {
        const holdT = (this.elapsed - this.kickTime) / (this.holdEnd - this.kickTime);
        this.rig.root.position.y = this.lockedMaxVaultLift * (1 - holdT * 0.22);
        this.applyHandstandBodyPose(this.lockedHandstandPitch + 0.06 * (1 - holdT * 0.4));
        this.rig.materials[2].emissiveIntensity = THREE.MathUtils.lerp(4.8, 3.2, holdT);
      }
    } else if (this.elapsed < this.landEnd) {
      // Phase 4b: Smoothly drop back onto all four hooves on stone
      const dropT = easeInOutCubic((this.elapsed - this.holdEnd) / (this.landEnd - this.holdEnd));
      const bodyRx = THREE.MathUtils.lerp(this.lockedHandstandPitch + 0.036, 0, dropT);
      this.rig.root.position.copy(this.kickSpot);
      this.rig.root.position.y = THREE.MathUtils.lerp(this.lockedMaxVaultLift * 0.78, 0, dropT);
      this.rig.root.rotation.y = this.lockedFacingAway;

      this.applyHandstandBodyPose(bodyRx);
      this.rig.legs[2].rotation.x = THREE.MathUtils.lerp(this.lockedPeakHindHipX, 0, dropT);
      this.rig.legs[3].rotation.x = THREE.MathUtils.lerp(this.lockedPeakHindHipX, 0, dropT);
      this.rig.hindHocks[0].rotation.x = 0;
      this.rig.hindHocks[1].rotation.x = 0;
      this.rig.tail.rotation.x = THREE.MathUtils.lerp(-1.75, -1.1, dropT);
      this.rig.materials[2].emissiveIntensity = THREE.MathUtils.lerp(3.2, 2.2, dropT);
    } else {
      // Phase 5: Animated gallop exit away from Trīsgalvis into mist
      const exitElapsed = this.elapsed - this.landEnd;
      const exitDur = this.duration - this.landEnd;
      const exitT = Math.min(1, exitElapsed / exitDur);
      const exitK = easeInQuad(exitT);

      this.rig.root.position.lerpVectors(this.kickSpot, this.exitPos, exitK);
      this.rig.root.position.y = 0;

      const exitYaw = Math.atan2(
        this.exitPos.x - this.kickSpot.x,
        this.exitPos.z - this.kickSpot.z,
      );
      const turnT = easeOutCubic(Math.min(1, exitT / 0.35));
      this.rig.root.rotation.y =
        this.lockedFacingAway + normalizeAngle(exitYaw - this.lockedFacingAway) * turnT;

      const ramp = Math.min(1, exitElapsed / 0.14);
      this.rig.body.position.set(0, 1.21 + Math.abs(Math.sin(exitElapsed * 14)) * 0.32 * ramp, 0);
      this.rig.body.rotation.x = Math.sin(exitElapsed * 18) * 0.08 * ramp;
      this.rig.neckGroup.rotation.x = 0;

      this.rig.legs[0].rotation.x = Math.sin(exitElapsed * 22) * 0.85 * ramp;
      this.rig.legs[1].rotation.x = Math.sin(exitElapsed * 22 + 0.55) * 0.85 * ramp;
      this.rig.legs[2].rotation.x = -Math.sin(exitElapsed * 22) * 0.85 * ramp;
      this.rig.legs[3].rotation.x = -Math.sin(exitElapsed * 22 + 0.55) * 0.85 * ramp;
      this.rig.hindHocks[0].rotation.x = Math.max(0, Math.sin(exitElapsed * 22) * 0.5) * ramp;
      this.rig.hindHocks[1].rotation.x =
        Math.max(0, Math.sin(exitElapsed * 22 + 0.55) * 0.5) * ramp;
      this.rig.tail.rotation.x = -1.1 + Math.sin(exitElapsed * 16) * 0.16 * ramp;
      this.rig.materials[2].emissiveIntensity = 2.2;

      const fade = exitT > 0.45 ? 1 - (exitT - 0.45) / 0.55 : 1;
      for (const m of this.rig.materials) {
        m.opacity = Math.max(0, fade * 0.9);
      }
    }

    if (this.elapsed >= this.duration) {
      this.reset();
      callbacks.onFinish();
    }
  }

  reset(): void {
    this.active = false;
    this.elapsed = 0;
    this.planted = false;
    this.kickLocked = false;
    this.kicked = false;
    this.rig.root.visible = false;
    this.rig.root.position.y = 0;
    this.rig.body.position.set(0, 1.21, 0);
    this.rig.body.rotation.set(0, 0, 0);
    this.rig.neckGroup.rotation.set(0, 0, 0);
    this.rig.tail.rotation.set(-1.1, 0, 0);
    for (const leg of this.rig.legs) {
      leg.rotation.set(0, 0, 0);
    }
    for (const hock of this.rig.hindHocks) {
      hock.rotation.set(0, 0, 0);
    }
    this.rig.materials[2].emissiveIntensity = 2.2;
    for (const m of this.rig.materials) {
      m.opacity = 0.9;
    }
  }
}
