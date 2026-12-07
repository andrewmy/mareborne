import * as THREE from 'three';
import {
  resetKurbadsRigPose,
  updateKurbadsPose,
  type KurbadsAnimState,
  type KurbadsRig,
} from '../art/kurbadsModel.ts';
import {
  InputBuffer,
  clampToPlayableBounds,
  evaluateDefense,
  isHitInMeleeArc,
  isInIFrames,
  normalizeAngle,
  type BufferedAction,
} from './combatMath.ts';
import {
  computeDissolveProgress,
  getKurbadsDeathTiming,
  selectKurbadsDeathVariant,
  type KurbadsDeathVariant,
} from './deathChoreography.ts';
import type { CombatTuning } from './tuning.ts';
import type { FrameInput } from '../input/inputManager.ts';

export type PlayerState = KurbadsAnimState;

export interface PlayerAttackSpec {
  state:
    | 'attack_light_1'
    | 'attack_light_2'
    | 'attack_light_3'
    | 'attack_heavy'
    | 'attack_jump_light'
    | 'attack_jump_heavy'
    | 'attack_dash';
  duration: number;
  activeStart: number;
  activeEnd: number;
  cancelStart: number;
  damage: number;
  postureDamage: number;
  staminaCost: number;
  range: number;
  halfAngle: number;
  lungeSpeed: number;
  heavy: boolean;
}

const ATTACK_SPECS: Record<PlayerAttackSpec['state'], PlayerAttackSpec> = {
  attack_light_1: {
    state: 'attack_light_1',
    duration: 0.62,
    activeStart: 0.21,
    activeEnd: 0.36,
    cancelStart: 0.42,
    damage: 68,
    postureDamage: 18,
    staminaCost: 22,
    range: 2.75,
    halfAngle: 1.25,
    lungeSpeed: 2.5,
    heavy: false,
  },
  attack_light_2: {
    state: 'attack_light_2',
    duration: 0.62,
    activeStart: 0.19,
    activeEnd: 0.35,
    cancelStart: 0.42,
    damage: 76,
    postureDamage: 20,
    staminaCost: 24,
    range: 2.8,
    halfAngle: 1.28,
    lungeSpeed: 2.7,
    heavy: false,
  },
  attack_light_3: {
    state: 'attack_light_3',
    duration: 0.72,
    activeStart: 0.26,
    activeEnd: 0.41,
    cancelStart: 0.5,
    damage: 102,
    postureDamage: 28,
    staminaCost: 30,
    range: 2.9,
    halfAngle: 1.05,
    lungeSpeed: 3.2,
    heavy: true,
  },
  attack_heavy: {
    state: 'attack_heavy',
    duration: 0.94,
    activeStart: 0.41,
    activeEnd: 0.56,
    cancelStart: 0.66,
    damage: 165,
    postureDamage: 50,
    staminaCost: 38,
    range: 3.1,
    halfAngle: 1.05,
    lungeSpeed: 4.2,
    heavy: true,
  },
  attack_jump_light: {
    state: 'attack_jump_light',
    duration: 0.32,
    activeStart: 0.12,
    activeEnd: 0.34,
    cancelStart: 0.18,
    damage: 92,
    postureDamage: 26,
    staminaCost: 22,
    range: 2.9,
    halfAngle: 1.25,
    lungeSpeed: 0,
    heavy: false,
  },
  attack_jump_heavy: {
    state: 'attack_jump_heavy',
    duration: 0.84,
    activeStart: 0.04,
    activeEnd: 0.24,
    cancelStart: 0.44,
    damage: 175,
    postureDamage: 62,
    staminaCost: 34,
    range: 3.6,
    halfAngle: 1.35,
    lungeSpeed: 0,
    heavy: true,
  },
  attack_dash: {
    state: 'attack_dash',
    duration: 0.46,
    activeStart: 0.13,
    activeEnd: 0.26,
    cancelStart: 0.34,
    damage: 78,
    postureDamage: 22,
    staminaCost: 24,
    range: 2.85,
    halfAngle: 1.0,
    lungeSpeed: 7.2,
    heavy: false,
  },
};

export interface PlayerHitBossEvent {
  damage: number;
  postureDamage: number;
  heavy: boolean;
  hitPoint: THREE.Vector3;
}

export interface PlayerCallbacks {
  onWhoosh: (heavy: boolean) => void;
  onRoll: () => void;
  onDodge: (pos: THREE.Vector3) => void;
  onJump: () => void;
  onFootstep: (sprint: boolean) => void;
  onJumpBootLand: (pos: THREE.Vector3) => void;
  onJumpSlamLand: (pos: THREE.Vector3, heavy: boolean) => void;
  onHeavySwingGroundSlam: (pos: THREE.Vector3, isHeavyR2: boolean) => void;
  onCritStart: () => void;
  onCritStrike: (stage: 1 | 2, hitPoint: THREE.Vector3) => void;
  onHealComplete: () => void;
  onMareCall: () => void;
  onDeflect: (pos: THREE.Vector3) => void;
  onBlock: (pos: THREE.Vector3, guardBreak: boolean) => void;
  onDamaged: (pos: THREE.Vector3) => void;
  onPoiseBreak: (pos: THREE.Vector3) => void;
  onDeath: () => void;
  onDeathBeat?: (beat: 'knee' | 'collapse', pos: THREE.Vector3) => void;
  onDeathDissolveStart?: (pos: THREE.Vector3) => void;
  onDeathDissolveTick?: (points: THREE.Vector3[], progress: number, finalBurst: boolean) => void;
}

export class PlayerController {
  readonly position = new THREE.Vector3(0, 0, 30.0);
  yaw = Math.PI; // facing -Z toward shrines and gate
  hp = 120;
  readonly maxHp = 120;
  stamina = 100;
  poise = 100;
  readonly maxPoise = 100;
  flasks = 3;
  readonly maxFlasks = 3;
  mareCharges = 0;
  discernmentBonus = 0; // +0.15 posture multiplier if Witch exposed
  witchChillTimer = 0;
  desecratedRun = false;

  state: PlayerState = 'idle';
  stateElapsed = 0;
  guardElapsed = 0;
  lockedOn = false;

  private staminaRegenDelayTimer = 0;
  private poiseResetTimer = 0;
  private velX = 0;
  private velZ = 0;
  private velY = 0;
  private airVelX = 0;
  private airVelZ = 0;
  private jumpAttackLanded = false;
  private jumpLandTimer = 0;
  private jumpHeavyPlungeApplied = false;
  private jumpHeavyClubImpacted = false;
  private rollDir = new THREE.Vector3(0, 0, -1);
  private knockbackVel = new THREE.Vector3();
  private hasHitThisSwing = false;
  private whooshFired = false;
  private heavySlamFired = false;
  private critHit1Fired = false;
  private critHit2Fired = false;
  private healApplied = false;
  private mareTriggeredThisState = false;
  private hitFlashTimer = 0;
  private smoothedTurnRate = 0;
  private readonly inputBuffer = new InputBuffer();
  private simTime = 0;
  private deathVariant: KurbadsDeathVariant = 'kneel_collapse';
  private deathBeat1Fired = false;
  private deathBeat2Fired = false;
  private deathDissolveStarted = false;
  private deathFinalBurstFired = false;
  private deathDustAccum = 0;
  private readonly deathSamplePoints: THREE.Vector3[];

  constructor(private readonly rig: KurbadsRig) {
    this.deathSamplePoints = rig.dissolveSampleNodes.map(() => new THREE.Vector3());
    this.reset(100);
  }

  reset(staminaMax: number): void {
    this.position.set(0, 0, 30.0);
    this.yaw = Math.PI;
    this.hp = this.maxHp;
    this.stamina = staminaMax;
    this.poise = this.maxPoise;
    this.flasks = this.maxFlasks;
    this.mareCharges = 0;
    this.discernmentBonus = 0;
    this.witchChillTimer = 0;
    this.desecratedRun = false;
    this.state = 'idle';
    this.stateElapsed = 0;
    this.guardElapsed = 0;
    this.lockedOn = false;
    this.staminaRegenDelayTimer = 0;
    this.poiseResetTimer = 0;
    this.velX = 0;
    this.velZ = 0;
    this.velY = 0;
    this.airVelX = 0;
    this.airVelZ = 0;
    this.jumpAttackLanded = false;
    this.jumpLandTimer = 0;
    this.jumpHeavyPlungeApplied = false;
    this.jumpHeavyClubImpacted = false;
    this.knockbackVel.set(0, 0, 0);
    this.hasHitThisSwing = false;
    this.whooshFired = false;
    this.heavySlamFired = false;
    this.critHit1Fired = false;
    this.critHit2Fired = false;
    this.healApplied = false;
    this.mareTriggeredThisState = false;
    this.hitFlashTimer = 0;
    this.smoothedTurnRate = 0;
    this.deathVariant = 'kneel_collapse';
    this.deathBeat1Fired = false;
    this.deathBeat2Fired = false;
    this.deathDissolveStarted = false;
    this.deathFinalBurstFired = false;
    this.deathDustAccum = 0;
    this.inputBuffer.clear();
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.yaw;
    resetKurbadsRigPose(this.rig);
  }

  clearInputBuffer(): void {
    this.inputBuffer.clear();
  }

  /**
   * Buffers combat button edges every frame — even during impact hitstop — so rolls never drop.
   */
  bufferInputs(input: FrameInput): void {
    if (input.roll) this.inputBuffer.push('roll', this.simTime);
    if (input.attackLight) this.inputBuffer.push('attack_light', this.simTime);
    if (input.attackHeavy) this.inputBuffer.push('attack_heavy', this.simTime);
    if (input.jump) this.inputBuffer.push('jump', this.simTime);
    if (input.heal) this.inputBuffer.push('heal', this.simTime);
    if (input.mareCall) this.inputBuffer.push('mare_call', this.simTime);
  }

  advanceClockOnly(dt: number): void {
    this.simTime += dt;
  }

  isAirborne(): boolean {
    return this.position.y > 0.02 || this.velY > 0;
  }

  isTrailActive(): boolean {
    if (this.state === 'attack_jump_light') {
      return this.stateElapsed >= 0.09 && (!this.jumpAttackLanded || this.jumpLandTimer <= 0.18);
    }
    if (this.state === 'attack_jump_heavy') {
      return this.stateElapsed >= 0.18 && (!this.jumpAttackLanded || this.jumpLandTimer <= 0.2);
    }
    if (this.state === 'attack_crit') {
      return this.stateElapsed >= 0.34 && this.stateElapsed <= 0.78;
    }
    const spec = this.getActiveAttackSpec();
    if (!spec) return false;
    return (
      this.stateElapsed >= Math.max(0, spec.activeStart - 0.04) &&
      this.stateElapsed <= spec.activeEnd + 0.09
    );
  }

  isWeaponActive(): boolean {
    if (this.state === 'attack_jump_light') {
      return this.stateElapsed >= 0.12 && (!this.jumpAttackLanded || this.jumpLandTimer <= 0.12);
    }
    if (this.state === 'attack_jump_heavy') {
      return this.jumpAttackLanded && this.jumpLandTimer >= 0.04 && this.jumpLandTimer <= 0.24;
    }
    if (
      this.state !== 'attack_light_1' &&
      this.state !== 'attack_light_2' &&
      this.state !== 'attack_light_3' &&
      this.state !== 'attack_heavy' &&
      this.state !== 'attack_dash'
    ) {
      return false;
    }
    const spec = ATTACK_SPECS[this.state];
    return this.stateElapsed >= spec.activeStart && this.stateElapsed <= spec.activeEnd;
  }

  isInvulnerable(tuning: CombatTuning): boolean {
    if (this.state === 'dead' || this.state === 'attack_crit') return true;
    if (this.state === 'roll') {
      return isInIFrames(this.stateElapsed, tuning);
    }
    if (this.state === 'knockdown' && this.stateElapsed >= 0.42) {
      return true;
    }
    if (this.state === 'mare_call' && this.stateElapsed < 0.38) {
      return true;
    }
    return false;
  }

  getActiveAttackSpec(): PlayerAttackSpec | null {
    if (
      this.state === 'attack_light_1' ||
      this.state === 'attack_light_2' ||
      this.state === 'attack_light_3' ||
      this.state === 'attack_heavy' ||
      this.state === 'attack_jump_light' ||
      this.state === 'attack_jump_heavy' ||
      this.state === 'attack_dash'
    ) {
      return ATTACK_SPECS[this.state];
    }
    return null;
  }

  private spendStamina(amount: number, tuning: CombatTuning): void {
    this.stamina = Math.max(0, this.stamina - amount);
    this.staminaRegenDelayTimer =
      this.stamina === 0 ? Math.max(tuning.staminaRegenDelay, 0.95) : tuning.staminaRegenDelay;
  }

  private computeDesiredMoveDir(input: FrameInput, cameraYaw: number): THREE.Vector3 {
    if (Math.abs(input.moveX) < 0.05 && Math.abs(input.moveY) < 0.05) {
      return new THREE.Vector3();
    }
    // Forward vector from camera toward player (camera sits at +sin(yaw), +cos(yaw) behind look target)
    const forwardX = -Math.sin(cameraYaw);
    const forwardZ = -Math.cos(cameraYaw);
    const rightX = Math.cos(cameraYaw);
    const rightZ = -Math.sin(cameraYaw);

    const dir = new THREE.Vector3(
      forwardX * -input.moveY + rightX * input.moveX,
      0,
      forwardZ * -input.moveY + rightZ * input.moveX,
    );
    // Preserve analog stick magnitude (slow walk -> jog) while clamping diagonals to 1.0
    const len = dir.length();
    if (len > 1) dir.divideScalar(len);
    return dir;
  }

  private startRoll(
    moveDir: THREE.Vector3,
    bossPos: THREE.Vector3,
    tuning: CombatTuning,
    callbacks: PlayerCallbacks,
  ): boolean {
    if (this.stamina <= 0) return false;
    this.spendStamina(tuning.rollStamina, tuning);
    this.state = 'roll';
    this.stateElapsed = 0;

    if (moveDir.lengthSq() > 0.004) {
      this.rollDir.copy(moveDir).normalize();
    } else if (this.lockedOn) {
      // Neutral roll while locked on: backstep/sidestep away from boss or forward if facing
      this.rollDir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const toBoss = new THREE.Vector3().subVectors(bossPos, this.position).setY(0);
      if (toBoss.lengthSq() > 0.1) {
        this.rollDir.copy(toBoss.normalize());
      }
    } else {
      this.rollDir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    }

    this.yaw = Math.atan2(this.rollDir.x, this.rollDir.z);
    callbacks.onRoll();
    return true;
  }

  private startJump(
    moveDir: THREE.Vector3,
    moveSpeed: number,
    callbacks: PlayerCallbacks,
  ): boolean {
    this.state = 'jump';
    this.stateElapsed = 0;
    this.velY = 8.4;
    const len = moveDir.length();
    if (len > 0.06) {
      this.airVelX = (moveDir.x / len) * moveSpeed;
      this.airVelZ = (moveDir.z / len) * moveSpeed;
    } else {
      this.airVelX = 0;
      this.airVelZ = 0;
    }
    if (len > 0.06 && !this.lockedOn) {
      this.yaw = Math.atan2(moveDir.x, moveDir.z);
    }
    callbacks.onJump();
    return true;
  }

  private startAttack(
    attackState: PlayerAttackSpec['state'],
    moveDir: THREE.Vector3,
    bossPos: THREE.Vector3,
    tuning: CombatTuning,
  ): boolean {
    const spec = ATTACK_SPECS[attackState];
    if (this.stamina <= 0) return false;
    this.spendStamina(spec.staminaCost, tuning);
    this.state = attackState;
    this.stateElapsed = 0;
    this.hasHitThisSwing = false;
    this.whooshFired = false;
    this.heavySlamFired = false;

    if (this.lockedOn) {
      this.yaw = Math.atan2(bossPos.x - this.position.x, bossPos.z - this.position.z);
    } else {
      const distBoss = this.position.distanceTo(bossPos);
      const bossYaw = Math.atan2(bossPos.x - this.position.x, bossPos.z - this.position.z);
      if (distBoss <= 7.0 && bossPos.z < 16) {
        if (moveDir.lengthSq() <= 0.01) {
          this.yaw = bossYaw;
        } else {
          const moveYaw = Math.atan2(moveDir.x, moveDir.z);
          this.yaw = Math.abs(normalizeAngle(moveYaw - bossYaw)) < 1.92 ? bossYaw : moveYaw;
        }
      } else if (moveDir.lengthSq() > 0.01) {
        this.yaw = Math.atan2(moveDir.x, moveDir.z);
      }
    }

    return true;
  }

  private startHeal(): boolean {
    if (this.flasks <= 0 || this.hp >= this.maxHp) return false;
    this.state = 'heal';
    this.stateElapsed = 0;
    this.healApplied = false;
    return true;
  }

  private sampleDeathPoints(): THREE.Vector3[] {
    this.rig.root.updateMatrixWorld(true);
    const nodes = this.rig.dissolveSampleNodes;
    for (let i = 0; i < nodes.length; i++) {
      nodes[i].getWorldPosition(this.deathSamplePoints[i]);
    }
    return this.deathSamplePoints;
  }

  private enterDeath(
    variant: KurbadsDeathVariant,
    away: THREE.Vector3,
    knockSpeed: number,
    callbacks: PlayerCallbacks,
  ): void {
    this.state = 'dead';
    this.stateElapsed = 0;
    this.deathVariant = variant;
    this.deathBeat1Fired = false;
    this.deathBeat2Fired = false;
    this.deathDissolveStarted = false;
    this.deathFinalBurstFired = false;
    this.deathDustAccum = 0;
    this.knockbackVel.copy(away).multiplyScalar(knockSpeed);
    if (variant === 'slam_launch' && this.position.y <= 0.05) {
      this.velY = Math.max(this.velY, 2.4);
    }
    callbacks.onDeath();
  }

  private startMareCall(
    bossPos: THREE.Vector3,
    arenaLocked: boolean,
    callbacks: PlayerCallbacks,
  ): boolean {
    if (!arenaLocked || this.mareCharges <= 0) return false;
    this.mareCharges -= 1;
    this.state = 'mare_call';
    this.stateElapsed = 0;
    this.mareTriggeredThisState = false;
    this.yaw = Math.atan2(bossPos.x - this.position.x, bossPos.z - this.position.z);
    callbacks.onMareCall();
    return true;
  }

  update(
    dt: number,
    input: FrameInput,
    cameraYaw: number,
    bossPos: THREE.Vector3,
    arenaLocked: boolean,
    tuning: CombatTuning,
    callbacks: PlayerCallbacks,
    bossCanBeCritted = false,
    bossCritSpotPos?: THREE.Vector3,
  ): void {
    this.simTime += dt;
    this.stateElapsed += dt;

    if (this.witchChillTimer > 0) {
      this.witchChillTimer = Math.max(0, this.witchChillTimer - dt);
    }
    if (this.poiseResetTimer > 0) {
      this.poiseResetTimer = Math.max(0, this.poiseResetTimer - dt);
      if (this.poiseResetTimer === 0) {
        this.poise = this.maxPoise;
      }
    }
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      const flash = this.hitFlashTimer > 0 ? 0.55 : 0;
      for (const m of this.rig.hitFlashMaterials) {
        m.emissive.setHex(0x8a1c1c);
        m.emissiveIntensity = flash;
      }
    }

    if (this.state === 'dead') {
      if (this.knockbackVel.lengthSq() > 0.01) {
        this.position.addScaledVector(this.knockbackVel, dt);
        this.knockbackVel.multiplyScalar(Math.exp(-7.5 * dt));
      }
      if (this.position.y > 0 || this.velY > 0) {
        this.velY -= 23.0 * dt;
        this.position.y += this.velY * dt;
        if (this.position.y <= 0) {
          this.position.y = 0;
          this.velY = 0;
        }
      }
      const clamped = clampToPlayableBounds(this.position.x, this.position.z, arenaLocked);
      this.position.x = clamped.x;
      this.position.z = clamped.z;
      this.rig.root.position.copy(this.position);
      this.rig.root.rotation.y = this.yaw;

      const timing = getKurbadsDeathTiming(this.deathVariant);
      const collapseProg = Math.min(1, this.stateElapsed / timing.collapseDuration);
      updateKurbadsPose(
        this.rig,
        'dead',
        collapseProg,
        0,
        false,
        dt,
        0,
        1,
        0,
        undefined,
        0,
        this.deathVariant,
      );

      if (!this.deathBeat1Fired && this.stateElapsed >= timing.beat1Time) {
        this.deathBeat1Fired = true;
        callbacks.onDeathBeat?.(timing.beat1Kind, this.position.clone());
      }
      if (!this.deathBeat2Fired && this.stateElapsed >= timing.beat2Time) {
        this.deathBeat2Fired = true;
        callbacks.onDeathBeat?.(timing.beat2Kind, this.position.clone());
      }

      const dissolveProg = computeDissolveProgress(
        this.stateElapsed,
        timing.dissolveStart,
        timing.dissolveDuration,
      );
      this.rig.dissolve.setProgress(dissolveProg, this.simTime, 0);

      if (dissolveProg > 0 && dissolveProg < 1) {
        if (!this.deathDissolveStarted) {
          this.deathDissolveStarted = true;
          callbacks.onDeathDissolveStart?.(this.position.clone());
        }
        this.deathDustAccum += dt;
        if (this.deathDustAccum >= 0.03) {
          this.deathDustAccum = 0;
          callbacks.onDeathDissolveTick?.(this.sampleDeathPoints(), dissolveProg, false);
        }
        if (!this.deathFinalBurstFired && dissolveProg >= 0.94) {
          this.deathFinalBurstFired = true;
          callbacks.onDeathDissolveTick?.(this.sampleDeathPoints(), dissolveProg, true);
        }
      }
      return;
    }

    const moveDir = this.computeDesiredMoveDir(input, cameraYaw);
    const prevYaw = this.yaw;
    let currentSpeed = 0;
    let strafeX = 0;
    let fwdRatio = 1;
    let lookOffset = 0;
    let phaseProgress = 0;

    // Stamina regeneration when not attacking, rolling, sprinting, or holding guard
    if (this.staminaRegenDelayTimer > 0) {
      this.staminaRegenDelayTimer = Math.max(0, this.staminaRegenDelayTimer - dt);
    } else if (this.state === 'idle' || this.state === 'move' || this.state === 'heal') {
      const chillFactor = this.witchChillTimer > 0 ? 0.6 : 1.0;
      this.stamina = Math.min(
        tuning.staminaMax,
        this.stamina + tuning.staminaRegenPerSec * chillFactor * dt,
      );
    } else if (this.state === 'guard') {
      const chillFactor = this.witchChillTimer > 0 ? 0.6 : 1.0;
      this.stamina = Math.min(
        tuning.staminaMax,
        this.stamina + tuning.staminaRegenPerSec * 0.25 * chillFactor * dt,
      );
    }

    // Apply decaying knockback
    if (this.knockbackVel.lengthSq() > 0.01) {
      this.position.addScaledVector(this.knockbackVel, dt);
      this.knockbackVel.multiplyScalar(Math.exp(-10 * dt));
    }

    const canFreeAction =
      this.state === 'idle' ||
      this.state === 'move' ||
      this.state === 'sprint' ||
      this.state === 'guard';

    const tryConsumeAction = (
      allowed: readonly BufferedAction[],
      nextLight: PlayerAttackSpec['state'] = 'attack_light_1',
    ): boolean => {
      const act = this.inputBuffer.consume(allowed, this.simTime, tuning.inputBufferWindow);
      if (!act) return false;
      if (act === 'roll') {
        return this.startRoll(moveDir, bossPos, tuning, callbacks);
      }
      if (act === 'jump') {
        const jumpMoveSpeed = input.sprint ? 10.2 : 6.8;
        return this.startJump(moveDir, jumpMoveSpeed, callbacks);
      }
      if (act === 'attack_light') {
        if (bossCanBeCritted) {
          this.state = 'attack_crit';
          this.stateElapsed = 0;
          this.critHit1Fired = false;
          this.critHit2Fired = false;
          this.hasHitThisSwing = true;
          this.inputBuffer.clear();
          this.yaw = Math.atan2(bossPos.x - this.position.x, bossPos.z - this.position.z);
          callbacks.onCritStart();
          return true;
        }
        const dashAttack = this.state === 'sprint' || this.state === 'roll';
        return this.startAttack(dashAttack ? 'attack_dash' : nextLight, moveDir, bossPos, tuning);
      }
      if (act === 'attack_heavy') {
        return this.startAttack('attack_heavy', moveDir, bossPos, tuning);
      }
      if (act === 'heal') {
        return this.startHeal();
      }
      if (act === 'mare_call') {
        return this.startMareCall(bossPos, arenaLocked, callbacks);
      }
      return false;
    };

    if (canFreeAction) {
      const acted = tryConsumeAction([
        'roll',
        'jump',
        'mare_call',
        'heal',
        'attack_heavy',
        'attack_light',
      ]);

      if (!acted) {
        if (input.guard) {
          if (this.state !== 'guard') {
            this.state = 'guard';
            this.stateElapsed = 0;
            this.guardElapsed = 0;
          } else {
            this.guardElapsed += dt;
          }
          // Guard walk (slower, facing boss if locked on)
          const walkSpeed = 3.6;
          const targetVx = moveDir.x * walkSpeed;
          const targetVz = moveDir.z * walkSpeed;
          const stepRate = moveDir.lengthSq() > 0.004 ? 44 * dt : 36 * dt;
          this.velX += Math.max(-stepRate, Math.min(stepRate, targetVx - this.velX));
          this.velZ += Math.max(-stepRate, Math.min(stepRate, targetVz - this.velZ));
          this.position.x += this.velX * dt;
          this.position.z += this.velZ * dt;
          currentSpeed = Math.hypot(this.velX, this.velZ);
          if (currentSpeed > 0.2) {
            strafeX =
              (-this.velX * Math.cos(this.yaw) + this.velZ * Math.sin(this.yaw)) / currentSpeed;
            fwdRatio =
              (this.velX * Math.sin(this.yaw) + this.velZ * Math.cos(this.yaw)) / currentSpeed;
          }
          if (this.lockedOn) {
            const targetYaw = Math.atan2(bossPos.x - this.position.x, bossPos.z - this.position.z);
            this.yaw += normalizeAngle(targetYaw - this.yaw) * Math.min(1, 18 * dt);
          } else if (moveDir.lengthSq() > 0.004) {
            const targetYaw = Math.atan2(moveDir.x, moveDir.z);
            this.yaw += normalizeAngle(targetYaw - this.yaw) * Math.min(1, 15 * dt);
          }
        } else {
          this.guardElapsed = 0;
          const moveMag = Math.min(1, moveDir.length());
          const hasMove = moveMag > 0.06;
          const sprinting = hasMove && moveMag > 0.35 && input.sprint && this.stamina > 4;
          const targetSpeed = sprinting ? 10.4 : hasMove ? 6.8 * moveMag : 0;
          const dirX = hasMove ? moveDir.x / moveMag : 0;
          const dirZ = hasMove ? moveDir.z / moveMag : 0;
          const targetVx = dirX * targetSpeed;
          const targetVz = dirZ * targetSpeed;
          const accel = hasMove ? 48 * dt : 38 * dt;
          this.velX += Math.max(-accel, Math.min(accel, targetVx - this.velX));
          this.velZ += Math.max(-accel, Math.min(accel, targetVz - this.velZ));
          this.position.x += this.velX * dt;
          this.position.z += this.velZ * dt;
          currentSpeed = Math.hypot(this.velX, this.velZ);

          if (hasMove) {
            if (sprinting) {
              this.state = 'sprint';
              this.stamina = Math.max(0, this.stamina - 16 * dt);
              this.staminaRegenDelayTimer = 0.22;
            } else {
              this.state = 'move';
            }
            if (currentSpeed > 0.2) {
              strafeX =
                (-this.velX * Math.cos(this.yaw) + this.velZ * Math.sin(this.yaw)) / currentSpeed;
              fwdRatio =
                (this.velX * Math.sin(this.yaw) + this.velZ * Math.cos(this.yaw)) / currentSpeed;
            }

            if (this.lockedOn && !sprinting) {
              const bossAngle = Math.atan2(
                bossPos.x - this.position.x,
                bossPos.z - this.position.z,
              );
              const moveAngle = Math.atan2(dirX, dirZ);
              const relMove = normalizeAngle(moveAngle - bossAngle);
              // Hip-lead circling: legs/hips turn toward travel arc while torso/head track the boss
              if (Math.abs(relMove) > 0.18 && Math.abs(relMove) < 2.45) {
                const desiredYaw = bossAngle + THREE.MathUtils.clamp(relMove * 0.72, -1.08, 1.08);
                this.yaw += normalizeAngle(desiredYaw - this.yaw) * Math.min(1, 14 * dt);
              } else {
                this.yaw += normalizeAngle(bossAngle - this.yaw) * Math.min(1, 18 * dt);
              }
              lookOffset = normalizeAngle(bossAngle - this.yaw);
            } else {
              const targetYaw = Math.atan2(dirX, dirZ);
              const deltaYaw = normalizeAngle(targetYaw - this.yaw);
              const isSharpReversal = Math.abs(deltaYaw) > 2.1;
              const turnLerp = isSharpReversal ? 17.5 : 13.5;
              this.yaw += deltaYaw * Math.min(1, turnLerp * dt);
              // Brief momentum plant on sharp >120° pivot instead of endless ice-spin
              if (isSharpReversal && currentSpeed > 2.0) {
                const plant = Math.max(0.7, 1 - 4.5 * dt);
                this.velX *= plant;
                this.velZ *= plant;
              }
            }
          } else {
            this.state = 'idle';
            if (this.lockedOn) {
              const targetYaw = Math.atan2(
                bossPos.x - this.position.x,
                bossPos.z - this.position.z,
              );
              this.yaw += normalizeAngle(targetYaw - this.yaw) * Math.min(1, 18 * dt);
            }
          }
        }
      } else if (this.state !== 'roll') {
        this.velX = 0;
        this.velZ = 0;
      }
    } else if (this.state === 'roll') {
      phaseProgress = Math.min(1, this.stateElapsed / tuning.rollDuration);
      // Explosive front-loaded FromSoft roll speed curve
      const speedCurve =
        phaseProgress < 0.55
          ? 1.9 * (1 - phaseProgress * 0.35)
          : Math.max(0.25, (1 - phaseProgress) * 1.45);
      const rollSpeed = (tuning.rollDistance / tuning.rollDuration) * speedCurve;
      this.position.addScaledVector(this.rollDir, rollSpeed * dt);

      if (this.stateElapsed >= Math.max(tuning.rollIFramesEnd, tuning.rollDuration * 0.76)) {
        tryConsumeAction(['attack_light', 'attack_heavy', 'roll', 'jump']);
      }
      if (this.state === 'roll' && this.stateElapsed >= tuning.rollDuration) {
        // Carry momentum cleanly into movement when stick/WASD is held
        if (moveDir.lengthSq() > 0.01) {
          const carry = input.sprint ? 8.8 : 6.4;
          this.velX = moveDir.x * carry;
          this.velZ = moveDir.z * carry;
          this.state = input.sprint ? 'sprint' : 'move';
        } else {
          this.velX = 0;
          this.velZ = 0;
          this.state = 'idle';
        }
        this.stateElapsed = 0;
      }
    } else if (this.state === 'jump') {
      this.velY -= 23.0 * dt;
      this.position.y += this.velY * dt;
      this.airVelX += moveDir.x * 6.8 * 0.35 * dt;
      this.airVelZ += moveDir.z * 6.8 * 0.35 * dt;
      const airSpeed = Math.hypot(this.airVelX, this.airVelZ);
      if (airSpeed > 10.2) {
        this.airVelX = (this.airVelX / airSpeed) * 10.2;
        this.airVelZ = (this.airVelZ / airSpeed) * 10.2;
      }
      this.position.x += this.airVelX * dt;
      this.position.z += this.airVelZ * dt;

      const bufferedJumpAtk =
        this.stateElapsed >= 0.045 && this.stamina > 0
          ? (this.inputBuffer.consume(
              ['attack_heavy', 'attack_light'],
              this.simTime,
              tuning.inputBufferWindow,
            ) ?? (input.attackHeavy ? 'attack_heavy' : input.attackLight ? 'attack_light' : null))
          : null;

      if (bufferedJumpAtk) {
        const isHeavy = bufferedJumpAtk === 'attack_heavy';
        const jumpState = isHeavy ? 'attack_jump_heavy' : 'attack_jump_light';
        this.inputBuffer.clear();
        this.spendStamina(ATTACK_SPECS[jumpState].staminaCost, tuning);
        this.state = jumpState;
        this.stateElapsed = 0;
        this.hasHitThisSwing = false;
        this.whooshFired = false;
        this.jumpAttackLanded = false;
        this.jumpLandTimer = 0;
        this.jumpHeavyPlungeApplied = false;
        this.jumpHeavyClubImpacted = false;
        const distToBoss = this.position.distanceTo(bossPos);
        if (this.lockedOn || (distToBoss <= 8.5 && bossPos.z < 16)) {
          this.yaw = Math.atan2(bossPos.x - this.position.x, bossPos.z - this.position.z);
        }
        if (isHeavy) {
          // Hold brief apex float on ascent without bouncing descending falls back up, then surge only if not already inside boss radius
          this.velY = this.velY > 0 ? Math.min(this.velY, 3.0) : Math.max(this.velY, -0.5);
          const surgeScale =
            bossPos.z < 16 ? THREE.MathUtils.clamp((distToBoss - 2.4) / 1.4, 0, 1) : 1;
          this.airVelX += Math.sin(this.yaw) * 4.2 * surgeScale;
          this.airVelZ += Math.cos(this.yaw) * 4.2 * surgeScale;
          const spd = Math.hypot(this.airVelX, this.airVelZ);
          if (spd > 12.6) {
            this.airVelX = (this.airVelX / spd) * 12.6;
            this.airVelZ = (this.airVelZ / spd) * 12.6;
          }
        } else {
          this.velY = Math.min(this.velY, 3.2);
        }
      } else if (this.position.y <= 0 && this.velY <= 0) {
        this.position.y = 0;
        this.velY = 0;
        if (moveDir.lengthSq() > 0.01) {
          this.velX = this.airVelX;
          this.velZ = this.airVelZ;
          this.state = input.sprint ? 'sprint' : 'move';
        } else {
          this.velX = 0;
          this.velZ = 0;
          this.state = 'idle';
        }
        this.stateElapsed = 0;
      }
    } else if (this.state === 'attack_jump_light') {
      const spec = ATTACK_SPECS.attack_jump_light;
      if (!this.whooshFired && this.stateElapsed >= 0.11) {
        this.whooshFired = true;
        callbacks.onWhoosh(false);
      }

      if (!this.jumpAttackLanded) {
        this.velY -= 25.0 * dt;
        this.position.y += this.velY * dt;
        this.position.x += this.airVelX * 0.92 * dt;
        this.position.z += this.airVelZ * 0.92 * dt;
        phaseProgress = Math.min(0.58, (this.stateElapsed / 0.38) * 0.58);

        if (this.position.y <= 0) {
          this.position.y = 0;
          this.velY = 0;
          this.jumpAttackLanded = true;
          this.jumpLandTimer = 0;
          callbacks.onJumpSlamLand(this.position.clone(), false);
        }
      } else {
        this.jumpLandTimer += dt;
        phaseProgress = 0.58 + 0.42 * Math.min(1, this.jumpLandTimer / spec.duration);
        if (this.jumpLandTimer >= spec.cancelStart) {
          tryConsumeAction(['roll', 'jump', 'attack_light', 'attack_heavy']);
        }
        if (this.state === 'attack_jump_light' && this.jumpLandTimer >= spec.duration) {
          this.state = 'idle';
          this.stateElapsed = 0;
        }
      }
    } else if (this.state === 'attack_jump_heavy') {
      const spec = ATTACK_SPECS.attack_jump_heavy;

      if (!this.jumpAttackLanded) {
        const toBossX = bossPos.x - this.position.x;
        const toBossZ = bossPos.z - this.position.z;
        const distToBoss = Math.hypot(toBossX, toBossZ);
        if (this.lockedOn || (distToBoss <= 8.5 && bossPos.z < 16)) {
          const bossYaw = Math.atan2(toBossX, toBossZ);
          if (this.lockedOn || Math.abs(normalizeAngle(bossYaw - this.yaw)) < 1.8) {
            this.yaw += normalizeAngle(bossYaw - this.yaw) * Math.min(1, 14 * dt);
          }
        }
        if (bossPos.z < 16 && distToBoss < 3.1 && distToBoss > 0.01) {
          const nx = toBossX / distToBoss;
          const nz = toBossZ / distToBoss;
          const inward = this.airVelX * nx + this.airVelZ * nz;
          if (inward > 0) {
            const brake = inward * Math.min(1, 16 * dt);
            this.airVelX -= nx * brake;
            this.airVelZ -= nz * brake;
          }
        }

        if (!this.jumpHeavyPlungeApplied && this.stateElapsed >= 0.22) {
          this.jumpHeavyPlungeApplied = true;
          this.velY = Math.min(this.velY, -14.5);
          if (!this.whooshFired) {
            this.whooshFired = true;
            callbacks.onWhoosh(true);
          }
        }
        // Apex hang (light gravity 0..0.22s) before explosive plunge drop
        this.velY -= (this.jumpHeavyPlungeApplied ? 54.0 : 6.5) * dt;
        this.position.y += this.velY * dt;
        this.position.x += this.airVelX * 0.9 * dt;
        this.position.z += this.airVelZ * 0.9 * dt;
        phaseProgress = this.jumpHeavyPlungeApplied
          ? 0.34 + Math.min(0.12, ((this.stateElapsed - 0.22) / 0.16) * 0.12)
          : (this.stateElapsed / 0.22) * 0.34;

        if (this.position.y <= 0) {
          // Beat 1: boots plant into stone while club is still driving down overhead
          this.position.y = 0;
          this.velY = 0;
          this.jumpAttackLanded = true;
          this.jumpLandTimer = 0;
          if (!this.whooshFired) {
            this.whooshFired = true;
            callbacks.onWhoosh(true);
          }
          callbacks.onJumpBootLand(this.position.clone());
        }
      } else {
        this.jumpLandTimer += dt;
        if (this.jumpLandTimer < 0.095 && this.lockedOn) {
          const bossYaw = Math.atan2(bossPos.x - this.position.x, bossPos.z - this.position.z);
          this.yaw += normalizeAngle(bossYaw - this.yaw) * Math.min(1, 10 * dt);
        }
        if (this.jumpLandTimer < 0.1) {
          phaseProgress = 0.46 + (this.jumpLandTimer / 0.1) * 0.12;
        } else {
          if (!this.jumpHeavyClubImpacted) {
            // Beat 2: heavy oak vāle crashes into stone 100 ms after boots land
            this.jumpHeavyClubImpacted = true;
            const clubPos = this.position
              .clone()
              .add(new THREE.Vector3(Math.sin(this.yaw) * 2.15, 0, Math.cos(this.yaw) * 2.15));
            callbacks.onJumpSlamLand(clubPos, true);
          }
          phaseProgress =
            0.58 + 0.42 * Math.min(1, (this.jumpLandTimer - 0.1) / (spec.duration - 0.1));
        }

        if (this.jumpLandTimer >= spec.cancelStart) {
          tryConsumeAction(['roll', 'jump', 'attack_light', 'attack_heavy']);
        }
        if (this.state === 'attack_jump_heavy' && this.jumpLandTimer >= spec.duration) {
          this.state = 'idle';
          this.stateElapsed = 0;
        }
      }
    } else if (
      this.state === 'attack_light_1' ||
      this.state === 'attack_light_2' ||
      this.state === 'attack_light_3' ||
      this.state === 'attack_heavy' ||
      this.state === 'attack_dash'
    ) {
      const spec = ATTACK_SPECS[this.state];
      phaseProgress = Math.min(1, this.stateElapsed / spec.duration);

      // Early roll/jump cancel in startup grace (0..80ms) or after active hit frames end
      if (this.stateElapsed <= 0.08 || this.stateElapsed >= spec.activeEnd + 0.04) {
        if (tryConsumeAction(['roll', 'jump'])) {
          updateKurbadsPose(
            this.rig,
            this.state,
            0,
            currentSpeed,
            this.mareCharges > 0,
            dt,
            strafeX,
          );
          return;
        }
      }

      // Mid-windup steering toward input direction or soft lock-free aim magnetism toward nearby boss
      if (this.stateElapsed <= spec.activeStart * 0.45) {
        if (moveDir.lengthSq() > 0.05) {
          const aimYaw = Math.atan2(moveDir.x, moveDir.z);
          this.yaw += normalizeAngle(aimYaw - this.yaw) * Math.min(1, 18 * dt);
        } else if (!this.lockedOn) {
          const distBoss = this.position.distanceTo(bossPos);
          if (distBoss <= 4.5 && bossPos.z < 12.2) {
            const bossYaw = Math.atan2(bossPos.x - this.position.x, bossPos.z - this.position.z);
            if (Math.abs(normalizeAngle(bossYaw - this.yaw)) < 1.1) {
              this.yaw += normalizeAngle(bossYaw - this.yaw) * Math.min(1, 12 * dt);
            }
          }
        }
      }

      // Fire swing whoosh right as the weapon releases forward out of windup
      if (!this.whooshFired && this.stateElapsed >= Math.max(0, spec.activeStart - 0.04)) {
        this.whooshFired = true;
        callbacks.onWhoosh(spec.heavy);
      }

      // Grounded half-step commitment just before/during active frames
      if (this.stateElapsed >= spec.activeStart * 0.55 && this.stateElapsed <= spec.activeEnd) {
        const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        this.position.addScaledVector(fwd, spec.lungeSpeed * dt);
      }

      // Overhead finisher / heavy crush ground slam feedback
      if (
        (this.state === 'attack_light_3' || this.state === 'attack_heavy') &&
        !this.heavySlamFired &&
        this.stateElapsed >= spec.activeStart + 0.07
      ) {
        this.heavySlamFired = true;
        const slamPos = this.position
          .clone()
          .add(new THREE.Vector3(Math.sin(this.yaw) * 2.1, 0.08, Math.cos(this.yaw) * 2.1));
        callbacks.onHeavySwingGroundSlam(slamPos, this.state === 'attack_heavy');
      }

      if (this.stateElapsed >= spec.cancelStart) {
        const isComboContinuer = this.state === 'attack_light_1' || this.state === 'attack_light_2';
        const nextLight: PlayerAttackSpec['state'] =
          this.state === 'attack_light_1' ? 'attack_light_2' : 'attack_light_3';
        const allowedActions: BufferedAction[] = isComboContinuer
          ? ['roll', 'jump', 'attack_light', 'attack_heavy', 'heal', 'mare_call']
          : ['roll', 'jump', 'heal', 'mare_call'];
        const chained = tryConsumeAction(allowedActions, nextLight);
        // Walk-cancel out of recovery: immediate on continuers, delayed to near-end on finishers
        const walkCancelAt = isComboContinuer ? spec.cancelStart : spec.duration - 0.08;
        if (!chained && this.stateElapsed >= walkCancelAt && moveDir.lengthSq() > 0.04) {
          const walkSpd = input.sprint ? 9.5 : 6.4;
          const len = moveDir.length();
          this.velX = (moveDir.x / len) * walkSpd;
          this.velZ = (moveDir.z / len) * walkSpd;
          this.state = input.sprint ? 'sprint' : 'move';
          this.stateElapsed = 0;
        }
      }

      if (this.state === spec.state && this.stateElapsed >= spec.duration) {
        this.state = 'idle';
        this.stateElapsed = 0;
      }
    } else if (this.state === 'attack_crit') {
      const critDur = 1.15;
      phaseProgress = Math.min(1, this.stateElapsed / critDur);
      const fromBoss = new THREE.Vector3().subVectors(this.position, bossPos).setY(0);
      if (fromBoss.lengthSq() < 0.01) fromBoss.set(0, 0, 1);
      fromBoss.normalize();

      if (this.stateElapsed <= 0.34) {
        const targetPos = bossCritSpotPos
          ? bossCritSpotPos.clone()
          : bossPos.clone().addScaledVector(fromBoss, 2.85);
        this.position.lerp(targetPos, Math.min(1, 14 * dt));
      }
      this.yaw = Math.atan2(bossPos.x - this.position.x, bossPos.z - this.position.z);

      if (!this.critHit1Fired && this.stateElapsed >= 0.44) {
        this.critHit1Fired = true;
        const hitPt = bossPos.clone().addScaledVector(fromBoss, 1.5).setY(1.4);
        callbacks.onCritStrike(1, hitPt);
      }
      if (!this.critHit2Fired && this.stateElapsed >= 0.68) {
        this.critHit2Fired = true;
        const hitPt = bossPos.clone().addScaledVector(fromBoss, 1.5).setY(1.85);
        callbacks.onCritStrike(2, hitPt);
      }
      if (this.stateElapsed >= critDur) {
        this.position.addScaledVector(fromBoss, 0.35);
        this.state = 'idle';
        this.stateElapsed = 0;
      }
    } else if (this.state === 'heal') {
      const healDur = 0.85;
      phaseProgress = Math.min(1, this.stateElapsed / healDur);
      this.position.addScaledVector(moveDir, 1.5 * dt);
      if (!this.healApplied && this.stateElapsed >= 0.42) {
        this.healApplied = true;
        this.flasks = Math.max(0, this.flasks - 1);
        this.hp = Math.min(this.maxHp, this.hp + 56);
        callbacks.onHealComplete();
      }
      if (this.stateElapsed >= 0.52) {
        tryConsumeAction(['roll']);
      }
      if (this.state === 'heal' && this.stateElapsed >= healDur) {
        this.state = 'idle';
        this.stateElapsed = 0;
      }
    } else if (this.state === 'mare_call') {
      const callDur = 0.56;
      phaseProgress = Math.min(1, this.stateElapsed / callDur);
      if (!this.mareTriggeredThisState && this.stateElapsed >= 0.16) {
        this.mareTriggeredThisState = true;
      }
      if (this.stateElapsed >= callDur) {
        this.state = 'idle';
        this.stateElapsed = 0;
      }
    } else if (this.state === 'hitstun') {
      if (this.stateElapsed >= 0.42) {
        this.state = 'idle';
        this.stateElapsed = 0;
      }
    } else if (this.state === 'knockdown') {
      const knockDur = 1.05;
      phaseProgress = Math.min(1, this.stateElapsed / knockDur);
      if (this.position.y > 0 || this.velY > 0) {
        this.velY -= 23.0 * dt;
        this.position.y += this.velY * dt;
        if (this.position.y <= 0) {
          this.position.y = 0;
          this.velY = 0;
        }
      }
      if (this.stateElapsed >= 0.8) {
        tryConsumeAction(['roll']);
      }
      if (this.state === 'knockdown' && this.stateElapsed >= knockDur) {
        this.state = 'idle';
        this.stateElapsed = 0;
      }
    } else if (this.state === 'guard_break') {
      if (this.stateElapsed >= 0.72) {
        this.state = 'idle';
        this.stateElapsed = 0;
      }
    }

    // Enforce playable arena/corridor bounds
    const clamped = clampToPlayableBounds(this.position.x, this.position.z, arenaLocked);
    this.position.x = clamped.x;
    this.position.z = clamped.z;
    if (
      this.state !== 'jump' &&
      this.state !== 'attack_jump_light' &&
      this.state !== 'attack_jump_heavy' &&
      this.state !== 'knockdown'
    ) {
      this.position.y = 0;
      this.velY = 0;
    }

    const rawTurnRate = dt > 0.0001 ? normalizeAngle(this.yaw - prevYaw) / dt : 0;
    this.smoothedTurnRate = THREE.MathUtils.lerp(
      this.smoothedTurnRate,
      rawTurnRate,
      Math.min(1, 14 * dt),
    );

    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.yaw;

    updateKurbadsPose(
      this.rig,
      this.state,
      phaseProgress,
      currentSpeed,
      this.mareCharges > 0,
      dt,
      strafeX,
      fwdRatio,
      this.smoothedTurnRate,
      callbacks.onFootstep,
      lookOffset,
    );
  }

  /**
   * Checks if Kurbads's current active attack hits the boss (once per swing).
   */
  tryHitBoss(
    bossPos: THREE.Vector3,
    bossIsStaggered: boolean,
    bossAlive: boolean,
    tuning: CombatTuning,
  ): PlayerHitBossEvent | null {
    if (!bossAlive || this.hasHitThisSwing) return null;
    const spec = this.getActiveAttackSpec();
    if (!spec) return null;
    if (bossPos.y - this.position.y > 2.4) return null;

    if (this.state === 'attack_jump_light') {
      const inWindow =
        this.stateElapsed >= spec.activeStart &&
        ((!this.jumpAttackLanded && this.position.y < 1.35) ||
          (this.jumpAttackLanded && this.jumpLandTimer <= 0.14));
      if (!inWindow) return null;
    } else if (this.state === 'attack_jump_heavy') {
      const inWindow =
        this.jumpAttackLanded && this.jumpLandTimer >= 0.04 && this.jumpLandTimer <= 0.24;
      if (!inWindow) return null;
    } else if (this.stateElapsed < spec.activeStart || this.stateElapsed > spec.activeEnd) {
      return null;
    }

    let hit = isHitInMeleeArc(
      { x: this.position.x, z: this.position.z },
      this.yaw,
      { x: bossPos.x, z: bossPos.z },
      spec.range,
      spec.halfAngle,
      1.85,
    );
    if (!hit && this.state === 'attack_jump_heavy') {
      const clubX = this.position.x + Math.sin(this.yaw) * 2.15;
      const clubZ = this.position.z + Math.cos(this.yaw) * 2.15;
      if (Math.hypot(bossPos.x - clubX, bossPos.z - clubZ) <= 3.6) {
        hit = true;
      }
    }
    if (!hit) return null;

    this.hasHitThisSwing = true;
    const staggerMult = bossIsStaggered ? 1.5 : 1.0;
    const postureMult = 1 + this.discernmentBonus;
    const damage = Math.round(spec.damage * tuning.playerDamageScale * staggerMult);
    const postureDamage = Math.round(spec.postureDamage * postureMult);

    const toPlayer = new THREE.Vector3().subVectors(this.position, bossPos).setY(0);
    if (toPlayer.lengthSq() < 0.01) toPlayer.set(0, 0, 1);
    toPlayer.normalize();
    const hitPoint = bossPos
      .clone()
      .addScaledVector(toPlayer, 1.55)
      .setY(bossPos.y + 1.35);

    return {
      damage,
      postureDamage,
      heavy: spec.heavy,
      hitPoint,
    };
  }

  receiveBossAttack(
    attackerPos: THREE.Vector3,
    rawDamage: number,
    isSlam: boolean,
    tuning: CombatTuning,
    callbacks: PlayerCallbacks,
  ): 'dodged' | 'deflect' | 'block' | 'guard_break' | 'hit' {
    if (this.isInvulnerable(tuning)) {
      if (this.state === 'roll') {
        callbacks.onDodge(this.position.clone().setY(1.1));
      }
      return 'dodged';
    }

    const wasAirborne = this.isAirborne();
    const scaledDmg = Math.round(rawDamage * tuning.bossDamageScale);
    const isGuarding = this.state === 'guard';
    const evalResult = evaluateDefense(
      this.guardElapsed,
      isGuarding,
      scaledDmg,
      this.stamina,
      tuning,
    );

    const away = new THREE.Vector3().subVectors(this.position, attackerPos).setY(0);
    if (away.lengthSq() < 0.01) away.set(0, 0, 1);
    away.normalize();

    const hitPos = this.position.clone().setY(1.25);

    if (evalResult.outcome === 'deflect') {
      this.spendStamina(evalResult.staminaCost, tuning);
      this.knockbackVel.copy(away).multiplyScalar(3.5);
      callbacks.onDeflect(hitPos);
      return 'deflect';
    }

    if (evalResult.outcome === 'block') {
      const stamCost = isSlam ? Math.round(evalResult.staminaCost * 1.25) : evalResult.staminaCost;
      if (this.stamina <= stamCost) {
        this.spendStamina(this.stamina, tuning);
        this.hp = Math.max(0, this.hp - Math.round(scaledDmg * 0.45));
        this.state = 'guard_break';
        this.stateElapsed = 0;
        this.knockbackVel.copy(away).multiplyScalar(11.5);
        callbacks.onBlock(hitPos, true);
        if (this.hp <= 0) {
          const variant = selectKurbadsDeathVariant({ isSlam, wasAirborne, guardBroken: true });
          this.enterDeath(variant, away, variant === 'slam_launch' ? 11.0 : 5.5, callbacks);
        }
        return 'guard_break';
      }
      this.spendStamina(stamCost, tuning);
      this.hp = Math.max(0, this.hp - evalResult.hpDamage);
      this.knockbackVel.copy(away).multiplyScalar(isSlam ? 11.5 : 6.5);
      callbacks.onBlock(hitPos, false);
      if (this.hp <= 0) {
        const variant = selectKurbadsDeathVariant({ isSlam, wasAirborne, guardBroken: false });
        this.enterDeath(variant, away, variant === 'slam_launch' ? 11.0 : 2.6, callbacks);
      }
      return 'block';
    }

    if (evalResult.outcome === 'guard_break') {
      this.spendStamina(evalResult.staminaCost, tuning);
      this.hp = Math.max(0, this.hp - evalResult.hpDamage);
      this.state = 'guard_break';
      this.stateElapsed = 0;
      this.knockbackVel.copy(away).multiplyScalar(isSlam ? 11.5 : 8.5);
      callbacks.onBlock(hitPos, true);
      if (this.hp <= 0) {
        const variant = selectKurbadsDeathVariant({ isSlam, wasAirborne, guardBroken: true });
        this.enterDeath(variant, away, variant === 'slam_launch' ? 11.0 : 5.5, callbacks);
      }
      return 'guard_break';
    }

    // Clean hit: apply poise damage and knockdown on slams or 0 poise
    this.hp = Math.max(0, this.hp - evalResult.hpDamage);
    this.hitFlashTimer = 0.16;
    this.poiseResetTimer = 4.0;
    this.poise -= isSlam ? 100 : 48;

    if (this.hp <= 0) {
      callbacks.onDamaged(hitPos);
      const variant = selectKurbadsDeathVariant({ isSlam, wasAirborne, guardBroken: false });
      this.enterDeath(variant, away, variant === 'slam_launch' ? 11.0 : 2.6, callbacks);
      return 'hit';
    }

    if (isSlam || this.poise <= 0) {
      this.poise = this.maxPoise;
      this.state = 'knockdown';
      this.stateElapsed = 0;
      this.velY = 3.8;
      this.knockbackVel.copy(away).multiplyScalar(12.5);
      callbacks.onPoiseBreak(hitPos);
    } else {
      this.knockbackVel.copy(away).multiplyScalar(8.0);
      callbacks.onDamaged(hitPos);
      this.state = 'hitstun';
      this.stateElapsed = 0;
    }
    return 'hit';
  }

  applyDirectTrapDamage(hpDamage: number, chillDuration: number, callbacks: PlayerCallbacks): void {
    this.hp = Math.max(1, this.hp - hpDamage);
    this.witchChillTimer = chillDuration;
    this.hitFlashTimer = 0.22;
    this.state = 'hitstun';
    this.stateElapsed = 0;
    callbacks.onDamaged(this.position.clone().setY(1.2));
  }
}
