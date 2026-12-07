import * as THREE from 'three';
import {
  resetTrisgalvisRigPose,
  updateTrisgalvisFlail,
  updateTrisgalvisPose,
  type TrisgalvisAnimState,
  type TrisgalvisHeadSlot,
  type TrisgalvisRig,
} from '../art/trisgalvisModel.ts';
import {
  clampToPlayableBounds,
  computeBossJumpArc,
  evaluateMareHeadKick,
  isBossBowedInSlamRecovery,
  isHitByShockwaveRing,
  isHitInMeleeArc,
  normalizeAngle,
  type MareHeadTearReason,
} from './combatMath.ts';
import {
  computeDissolveProgress,
  getTrisgalvisDeathTiming,
  selectTrisgalvisDeathVariant,
  type TrisgalvisDeathVariant,
} from './deathChoreography.ts';
import type { CombatTuning } from './tuning.ts';

export type BossState = TrisgalvisAnimState;

interface BossAttackWindow {
  start: number;
  end: number;
  damage: number;
  range: number;
  halfAngle: number;
  isSlam?: boolean;
  shockwaveRadius?: number;
}

interface BossAttackSpec {
  state:
    | 'attack_chain_slam'
    | 'attack_chain_combo'
    | 'attack_sweep'
    | 'attack_colossal_drop'
    | 'attack_jump_slam'
    | 'attack_ankle_stomp';
  duration: number;
  windows: BossAttackWindow[];
  tellTime: number;
  delayedTell?: boolean;
  expandingShockwave?: {
    start: number;
    end: number;
    minRadius: number;
    maxRadius: number;
    bandWidth: number;
    damage: number;
  };
}

const BOSS_ATTACKS: Record<BossAttackSpec['state'], BossAttackSpec> = {
  attack_chain_slam: {
    state: 'attack_chain_slam',
    duration: 2.35,
    tellTime: 0.14,
    windows: [],
  },
  attack_chain_combo: {
    state: 'attack_chain_combo',
    duration: 2.85,
    tellTime: 0.12,
    windows: [],
  },
  attack_sweep: {
    state: 'attack_sweep',
    duration: 1.85,
    tellTime: 0.14,
    windows: [
      {
        start: 0.72,
        end: 1.02,
        damage: 34,
        range: 7.6,
        halfAngle: 1.45,
      },
    ],
  },
  attack_colossal_drop: {
    state: 'attack_colossal_drop',
    duration: 3.1,
    tellTime: 1.0,
    delayedTell: true,
    windows: [
      {
        start: 1.58,
        end: 1.68,
        damage: 62,
        range: 6.4,
        halfAngle: 0.95,
        isSlam: true,
        shockwaveRadius: 12.0,
      },
    ],
    expandingShockwave: {
      start: 1.58,
      end: 2.26,
      minRadius: 2.2,
      maxRadius: 12.0,
      bandWidth: 1.4,
      damage: 32,
    },
  },
  attack_jump_slam: {
    state: 'attack_jump_slam',
    duration: 2.45,
    tellTime: 0.14,
    delayedTell: true,
    windows: [
      {
        start: 1.28,
        end: 1.4,
        damage: 48,
        range: 3.8,
        halfAngle: Math.PI,
        isSlam: true,
        shockwaveRadius: 9.6,
      },
    ],
    expandingShockwave: {
      start: 1.28,
      end: 1.84,
      minRadius: 2.0,
      maxRadius: 9.6,
      bandWidth: 1.35,
      damage: 26,
    },
  },
  attack_ankle_stomp: {
    state: 'attack_ankle_stomp',
    duration: 1.35,
    tellTime: 0.12,
    windows: [
      {
        start: 0.7,
        end: 0.78,
        damage: 30,
        range: 3.5,
        halfAngle: Math.PI,
        isSlam: true,
        shockwaveRadius: 3.6,
      },
    ],
  },
};

export interface BossHitPlayerEvent {
  damage: number;
  isSlam: boolean;
}

export interface BossCallbacks {
  onTell: (delayed: boolean) => void;
  onChainRattle: () => void;
  onChainSlamImpact: (pos: THREE.Vector3) => void;
  onChainScrape: () => void;
  onChainDragSpark: (pos: THREE.Vector3, dragDir: THREE.Vector3) => void;
  onSlamImpact: (
    pos: THREE.Vector3,
    radius: number,
    colossal?: boolean,
    duration?: number,
    minRadius?: number,
  ) => void;
  onColossalWarning: (pos: THREE.Vector3 | null, progress: number) => void;
  onJumpTakeoff: (pos: THREE.Vector3) => void;
  onJumpSlamLand: (pos: THREE.Vector3, radius: number, duration: number, minRadius: number) => void;
  onPhase2Roar: (pos: THREE.Vector3) => void;
  onStaggerBreak: (pos: THREE.Vector3) => void;
  onCauterizedStumpEmber?: (pos: THREE.Vector3) => void;
  onDeath: (pos: THREE.Vector3) => void;
  onDeathBeat?: (beat: 'knee' | 'collapse', pos: THREE.Vector3) => void;
  onDeathDissolveStart?: (pos: THREE.Vector3) => void;
  onDeathDissolveTick?: (points: THREE.Vector3[], progress: number, finalBurst: boolean) => void;
}

export interface MareKickResult {
  damageDealt: number;
  killed: boolean;
  staggered: boolean;
  headSevered: boolean;
  severedSlot: TrisgalvisHeadSlot | null;
  headWorldPos: THREE.Vector3 | null;
  headWorldQuat: THREE.Quaternion | null;
  headSpec: { scale: number; hornSpread: number } | null;
  reason: MareHeadTearReason;
}

const _anchorWorld = new THREE.Vector3();
const _dragDir = new THREE.Vector3();
const _endPos = new THREE.Vector3();
const _flailStartArc = new THREE.Vector3();
const _kickHeadPos = new THREE.Vector3();
const _stumpWorld = new THREE.Vector3();

export class BossController {
  readonly position = new THREE.Vector3(0, 0, -5.5);
  yaw = 0; // facing +Z toward threshold gate
  hp = 1100;
  readonly maxHp = 1100;
  posture = 0;
  readonly maxPosture = 100;
  phase2 = false;

  state: BossState = 'dormant';
  stateElapsed = 0;

  private postureDecayDelay = 0;
  private attackCooldown = 0.9;
  private hitFlashTimer = 0;
  private hitFlinchTimer = 0;
  private hitFlinchMax = 0.2;
  private flinchSide = 1;
  private flinchIntensity = 1;
  private flinchDir = new THREE.Vector3(0, 0, -1);
  private critInProgress = false;
  private tellPlayed = false;
  private windowsHit = new Set<number>();
  private shockwaveRingHit = false;
  private slamFired = false;
  private phase2Triggered = false;
  private firstAttackDone = false;
  private lastAttack: BossAttackSpec['state'] | null = null;
  private slamImpactOrigin = new THREE.Vector3();

  // Live chained great-flail runtime tracking
  private readonly flailHeadPos = new THREE.Vector3(1.5, 0.9, -5.5);
  private readonly flailHeadDir = new THREE.Vector3(0, -1, 0);
  private readonly flailTargetPos = new THREE.Vector3(0, 0.24, 2.0);
  private flailRattlePlayed = false;
  private flailScrapePlayed = false;
  private flailSlamHit = false;
  private flailDragHit = false;
  private flailSweepHit = false;
  private flailDragSparkTimer = 0;
  private flailTrailActive = false;
  private readonly jumpStartPos = new THREE.Vector3();
  private readonly jumpTargetPos = new THREE.Vector3();
  private jumpPeakHeight = 4.4;
  private jumpTakeoffFired = false;
  private deathVariant: TrisgalvisDeathVariant = 'kneel_collapse';
  private deathBeat1Fired = false;
  private deathBeat2Fired = false;
  private deathDissolveStarted = false;
  private deathFinalBurstFired = false;
  private deathDustAccum = 0;
  private readonly deathSamplePoints: THREE.Vector3[];
  private readonly severedHeads = new Set<TrisgalvisHeadSlot>();
  private stumpSmokeAccum = 0;
  private mareOpeningAtCall = false;
  private mareIncoming = false;

  constructor(private readonly rig: TrisgalvisRig) {
    this.deathSamplePoints = rig.dissolveSampleNodes.map(() => new THREE.Vector3());
    this.reset();
  }

  reset(): void {
    this.position.set(0, 0, -5.5);
    this.yaw = 0;
    this.hp = this.maxHp;
    this.posture = 0;
    this.phase2 = false;
    this.state = 'dormant';
    this.stateElapsed = 0;
    this.postureDecayDelay = 0;
    this.attackCooldown = 0.7;
    this.hitFlashTimer = 0;
    this.hitFlinchTimer = 0;
    this.hitFlinchMax = 0.2;
    this.flinchSide = 1;
    this.flinchIntensity = 1;
    this.flinchDir.set(0, 0, -1);
    this.critInProgress = false;
    this.tellPlayed = false;
    this.windowsHit.clear();
    this.shockwaveRingHit = false;
    this.slamFired = false;
    this.phase2Triggered = false;
    this.firstAttackDone = false;
    this.lastAttack = null;
    this.flailRattlePlayed = false;
    this.flailScrapePlayed = false;
    this.flailSlamHit = false;
    this.flailDragHit = false;
    this.flailSweepHit = false;
    this.flailDragSparkTimer = 0;
    this.flailTrailActive = false;
    this.jumpStartPos.copy(this.position);
    this.jumpTargetPos.copy(this.position);
    this.jumpPeakHeight = 4.4;
    this.jumpTakeoffFired = false;
    this.deathVariant = 'kneel_collapse';
    this.deathBeat1Fired = false;
    this.deathBeat2Fired = false;
    this.deathDissolveStarted = false;
    this.deathFinalBurstFired = false;
    this.deathDustAccum = 0;
    this.severedHeads.clear();
    this.stumpSmokeAccum = 0;
    this.mareOpeningAtCall = false;
    this.mareIncoming = false;
    this.rig.root.position.copy(this.position);
    this.rig.root.rotation.y = this.yaw;
    resetTrisgalvisRigPose(this.rig);
    this.flailHeadPos.set(1.5, 0.75, -5.2);
    this.flailHeadDir.set(0, -1, 0);
    updateTrisgalvisPose(this.rig, 'dormant', 0, false, 0, 0.016);
    updateTrisgalvisFlail(this.rig, this.flailHeadPos, this.flailHeadDir, 0.12, false);
  }

  wake(): void {
    if (this.state === 'dormant') {
      this.state = 'idle';
      this.stateElapsed = 0;
      this.attackCooldown = 0.55;
    }
  }

  getLockOnWorldPos(): THREE.Vector3 {
    return new THREE.Vector3(this.position.x, this.position.y + 2.85, this.position.z);
  }

  isAirborne(): boolean {
    return this.position.y > 1.2;
  }

  isWeaponActive(): boolean {
    return this.flailTrailActive;
  }

  getCritSpotWorldPos(): THREE.Vector3 {
    return new THREE.Vector3(
      this.position.x + Math.sin(this.yaw) * 2.45,
      0,
      this.position.z + Math.cos(this.yaw) * 2.45,
    );
  }

  canBeCritted(playerPos: THREE.Vector3): boolean {
    if (this.state !== 'staggered' || this.critInProgress || this.mareIncoming) return false;
    const spot = this.getCritSpotWorldPos();
    return Math.hypot(playerPos.x - spot.x, playerPos.z - spot.z) <= 2.2;
  }

  get severedHeadCount(): number {
    return this.severedHeads.size;
  }

  get effectiveMaxPosture(): number {
    return Math.max(50, this.maxPosture - this.severedHeads.size * 20);
  }

  private getSpeedWeakeningScale(): number {
    return Math.max(0.75, 1 - this.severedHeads.size * 0.1);
  }

  private getDamageWeakeningScale(): number {
    return Math.max(0.7, 1 - this.severedHeads.size * 0.12);
  }

  getNextSeverableHeadSlot(allowCenter = false): TrisgalvisHeadSlot | null {
    if (!this.severedHeads.has('left')) return 'left';
    if (!this.severedHeads.has('right')) return 'right';
    if (allowCenter && !this.severedHeads.has('center')) return 'center';
    return null;
  }

  getMareKickTargetWorldPos(): THREE.Vector3 {
    const slot = this.getNextSeverableHeadSlot(true) ?? 'center';
    this.rig.root.updateMatrixWorld(true);
    this.rig.heads[slot].getWorldPosition(_kickHeadPos);
    _kickHeadPos.y += 0.32;
    return _kickHeadPos;
  }

  notifyMareIncoming(): void {
    this.mareIncoming = true;
    this.mareOpeningAtCall =
      this.state === 'staggered' || isBossBowedInSlamRecovery(this.state, this.stateElapsed);
    if (this.state === 'staggered') {
      // Keep Trīsgalvis knelt while Mother Mare charges in for the head kick
      this.stateElapsed = Math.min(this.stateElapsed, 2.5);
    }
  }

  clearMareIncoming(): void {
    this.mareIncoming = false;
  }

  private sampleDeathPoints(): THREE.Vector3[] {
    this.rig.root.updateMatrixWorld(true);
    const nodes = this.rig.dissolveSampleNodes;
    const activePoints: THREE.Vector3[] = [];
    for (let i = 0; i < nodes.length; i++) {
      let obj: THREE.Object3D | null = nodes[i];
      let visible = true;
      while (obj) {
        if (!obj.visible) {
          visible = false;
          break;
        }
        obj = obj.parent;
      }
      if (!visible) continue;
      nodes[i].getWorldPosition(this.deathSamplePoints[i]);
      activePoints.push(this.deathSamplePoints[i]);
    }
    return activePoints;
  }

  private enterDeath(variant: TrisgalvisDeathVariant, callbacks: BossCallbacks): void {
    this.critInProgress = false;
    this.flailTrailActive = false;
    this.state = 'dead';
    this.stateElapsed = 0;
    this.deathVariant = variant;
    this.deathBeat1Fired = false;
    this.deathBeat2Fired = false;
    this.deathDissolveStarted = false;
    this.deathFinalBurstFired = false;
    this.deathDustAccum = 0;
    callbacks.onDeath(this.position.clone());
  }

  beginCriticalHit(): void {
    if (this.state === 'staggered') {
      this.critInProgress = true;
    }
  }

  applyCriticalHit(
    damage: number,
    finalHit: boolean,
    hitFromDir: THREE.Vector3,
    callbacks: BossCallbacks,
  ): { killed: boolean } {
    if (this.state === 'dead') return { killed: false };
    const wasStaggered = this.state === 'staggered';
    this.hp = Math.max(0, this.hp - damage);
    this.hitFlashTimer = 0.22;
    this.hitFlinchMax = finalHit ? 0.38 : 0.24;
    this.hitFlinchTimer = this.hitFlinchMax;
    this.flinchIntensity = finalHit ? 1.5 : 1.0;
    this.flinchSide = finalHit ? -1 : 1;
    this.flinchDir.copy(hitFromDir).setY(0);
    if (this.flinchDir.lengthSq() > 0.001) this.flinchDir.normalize();

    if (this.hp <= 0) {
      const variant = selectTrisgalvisDeathVariant({
        wasStaggered,
        fromCritical: true,
        heavyBlow: true,
      });
      this.enterDeath(variant, callbacks);
      return { killed: true };
    }

    if (finalHit) {
      this.critInProgress = false;
      this.state = 'idle';
      this.stateElapsed = 0;
      this.attackCooldown = 0.9;
    }
    return { killed: false };
  }

  takeHit(
    damage: number,
    postureDamage: number,
    callbacks: BossCallbacks,
    heavy = false,
    hitFromDir?: THREE.Vector3,
  ): { killed: boolean; staggered: boolean } {
    if (this.state === 'dead') return { killed: false, staggered: false };

    const wasStaggered = this.state === 'staggered';
    this.hp = Math.max(0, this.hp - damage);
    this.hitFlashTimer = heavy ? 0.18 : 0.14;
    this.hitFlinchMax = heavy ? 0.28 : 0.2;
    this.hitFlinchTimer = this.hitFlinchMax;
    this.flinchIntensity = heavy ? 1.15 : 0.72;
    this.flinchSide = -this.flinchSide;
    if (hitFromDir && hitFromDir.lengthSq() > 0.001) {
      this.flinchDir.copy(hitFromDir).setY(0).normalize();
    }
    this.postureDecayDelay = 5.0;

    if (this.hp <= 0) {
      const variant = selectTrisgalvisDeathVariant({
        wasStaggered,
        fromCritical: false,
        heavyBlow: heavy,
      });
      this.enterDeath(variant, callbacks);
      return { killed: true, staggered: false };
    }

    let staggered = false;
    if (this.state !== 'staggered') {
      this.posture += postureDamage;
      if (this.posture >= this.effectiveMaxPosture) {
        this.posture = 0;
        this.flailTrailActive = false;
        this.state = 'staggered';
        this.stateElapsed = 0;
        staggered = true;
        callbacks.onStaggerBreak(this.position.clone().setY(1.8));
      }
    }

    return { killed: false, staggered };
  }

  addPostureOnly(amount: number, callbacks: BossCallbacks): boolean {
    if (this.state === 'dead' || this.state === 'staggered') return false;
    this.postureDecayDelay = 5.0;
    this.posture += amount;
    if (this.posture >= this.effectiveMaxPosture) {
      this.posture = 0;
      this.flailTrailActive = false;
      this.state = 'staggered';
      this.stateElapsed = 0;
      callbacks.onStaggerBreak(this.position.clone().setY(1.8));
      return true;
    }
    return false;
  }

  forceMareKick(
    damage: number,
    postureDamage: number,
    kickDir: THREE.Vector3,
    callbacks: BossCallbacks,
  ): MareKickResult {
    this.mareIncoming = false;
    if (this.state === 'dead') {
      return {
        damageDealt: 0,
        killed: false,
        staggered: false,
        headSevered: false,
        severedSlot: null,
        headWorldPos: null,
        headWorldQuat: null,
        headSpec: null,
        reason: 'none',
      };
    }

    const bonusDamage = 100;
    const isLethal = this.hp <= damage + bonusDamage;
    const evalRes = evaluateMareHeadKick({
      bossState: this.state,
      bossStateElapsed: this.stateElapsed,
      bossPosture: this.posture,
      bossMaxPosture: this.effectiveMaxPosture,
      kickPostureDamage: postureDamage,
      severedHeadCount: this.severedHeads.size,
      calledDuringOpening: this.mareOpeningAtCall,
      isLethal,
    });
    this.mareOpeningAtCall = false;

    const damageDealt = evalRes.tearsHead ? damage + bonusDamage : damage;
    this.hp = Math.max(0, this.hp - damageDealt);
    this.hitFlashTimer = evalRes.tearsHead ? 0.28 : 0.22;
    this.hitFlinchMax = evalRes.tearsHead ? 0.52 : 0.34;
    this.hitFlinchTimer = this.hitFlinchMax;
    this.flinchIntensity = evalRes.tearsHead ? 1.85 : 1.25;
    this.flinchSide = -this.flinchSide;
    if (kickDir.lengthSq() > 0.001) {
      this.flinchDir.copy(kickDir).setY(0).normalize();
    }
    this.postureDecayDelay = 5.5;

    let headSevered = false;
    let severedSlot: TrisgalvisHeadSlot | null = null;
    let headWorldPos: THREE.Vector3 | null = null;
    let headWorldQuat: THREE.Quaternion | null = null;
    let headSpec: { scale: number; hornSpread: number } | null = null;

    if (evalRes.tearsHead) {
      const slot = this.getNextSeverableHeadSlot(this.hp <= 0);
      if (slot) {
        this.rig.root.updateMatrixWorld(true);
        const headObj = this.rig.heads[slot];
        headWorldPos = new THREE.Vector3();
        headWorldQuat = new THREE.Quaternion();
        headObj.getWorldPosition(headWorldPos);
        headObj.getWorldQuaternion(headWorldQuat);
        headSpec = this.rig.headScales[slot];

        this.severedHeads.add(slot);
        headObj.visible = false;
        this.rig.headStumps[slot].visible = true;
        headSevered = true;
        severedSlot = slot;
      }
    }

    if (this.hp <= 0) {
      this.enterDeath('heavy_topple', callbacks);
      return {
        damageDealt,
        killed: true,
        staggered: false,
        headSevered,
        severedSlot,
        headWorldPos,
        headWorldQuat,
        headSpec,
        reason: evalRes.reason,
      };
    }

    const staggered = false;
    if (headSevered) {
      // Close any stagger/crit opening so Trīsgalvis reels upright and recovers cleanly
      this.critInProgress = false;
      this.posture = 0;
      this.flailTrailActive = false;
      this.state = 'idle';
      this.stateElapsed = 0;
      this.attackCooldown = 1.15 + this.severedHeads.size * 0.14;
    } else if (evalRes.breaksPosture) {
      this.posture = 0;
      this.flailTrailActive = false;
      this.state = 'staggered';
      this.stateElapsed = 0;
      callbacks.onStaggerBreak(this.position.clone().setY(1.8));
      return {
        damageDealt,
        killed: false,
        staggered: true,
        headSevered,
        severedSlot,
        headWorldPos,
        headWorldQuat,
        headSpec,
        reason: evalRes.reason,
      };
    } else if (this.state !== 'staggered') {
      this.posture += postureDamage;
    }

    return {
      damageDealt,
      killed: false,
      staggered,
      headSevered,
      severedSlot,
      headWorldPos,
      headWorldQuat,
      headSpec,
      reason: evalRes.reason,
    };
  }

  private pickNextAttack(distToPlayer: number): BossAttackSpec['state'] {
    let chosen: BossAttackSpec['state'];
    if (!this.firstAttackDone) {
      this.firstAttackDone = true;
      chosen = distToPlayer > 7.5 ? 'attack_jump_slam' : 'attack_chain_slam';
    } else if (distToPlayer > 6.5) {
      const r = Math.random();
      const jumpChance = this.phase2 ? 0.5 : 0.44;
      if (this.lastAttack !== 'attack_jump_slam' && r < jumpChance) {
        chosen = 'attack_jump_slam';
      } else {
        const sub = Math.random();
        if (sub < 0.42) chosen = 'attack_chain_slam';
        else if (sub < 0.76) chosen = 'attack_chain_combo';
        else chosen = 'attack_colossal_drop';
      }
    } else if (
      distToPlayer <= 4.2 &&
      this.lastAttack !== 'attack_ankle_stomp' &&
      Math.random() < 0.36
    ) {
      chosen = 'attack_ankle_stomp';
    } else {
      const r = Math.random();
      if (this.lastAttack !== 'attack_jump_slam' && r < 0.26) {
        chosen = 'attack_jump_slam';
      } else {
        const sub = Math.random();
        if (sub < 0.36) chosen = 'attack_sweep';
        else if (sub < 0.7) chosen = 'attack_chain_combo';
        else chosen = 'attack_colossal_drop';
      }
    }
    this.lastAttack = chosen;
    return chosen;
  }

  private resetAttackFlags(): void {
    this.tellPlayed = false;
    this.windowsHit.clear();
    this.shockwaveRingHit = false;
    this.slamFired = false;
    this.flailRattlePlayed = false;
    this.flailScrapePlayed = false;
    this.flailSlamHit = false;
    this.flailDragHit = false;
    this.flailSweepHit = false;
    this.flailDragSparkTimer = 0;
    this.flailTrailActive = false;
    this.jumpTakeoffFired = false;
    this.jumpStartPos.copy(this.position);
    this.jumpTargetPos.copy(this.position);
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    playerAlive: boolean,
    tuning: CombatTuning,
    callbacks: BossCallbacks,
  ): BossHitPlayerEvent | null {
    const speedScale =
      tuning.bossSpeedScale * (this.phase2 ? 1.32 : 1.18) * this.getSpeedWeakeningScale();
    this.stateElapsed += dt * (this.state.startsWith('attack_') ? speedScale : 1.0);

    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      const flash = this.hitFlashTimer > 0 ? 0.85 * Math.min(1, this.hitFlashTimer / 0.14) : 0;
      for (const m of this.rig.hitFlashMaterials) {
        m.emissive.setHex(0xfff0c4);
        m.emissiveIntensity = flash;
      }
    }
    if (this.hitFlinchTimer > 0) {
      this.hitFlinchTimer = Math.max(0, this.hitFlinchTimer - dt);
    }

    if (this.state === 'dead') {
      if (this.position.y > 0) {
        this.position.y = Math.max(0, this.position.y - 18 * dt);
      }
      const flinchNorm = this.hitFlinchTimer > 0 ? this.hitFlinchTimer / this.hitFlinchMax : 0;
      const recoil = Math.sin(flinchNorm * Math.PI) * (0.28 * this.flinchIntensity);
      this.rig.root.position.set(
        this.position.x + this.flinchDir.x * recoil,
        this.position.y,
        this.position.z + this.flinchDir.z * recoil,
      );
      this.rig.root.rotation.y = this.yaw;

      const timing = getTrisgalvisDeathTiming(this.deathVariant);
      const collapseProg = Math.min(1, this.stateElapsed / timing.collapseDuration);
      updateTrisgalvisPose(
        this.rig,
        'dead',
        collapseProg,
        this.phase2,
        0,
        dt,
        flinchNorm,
        this.flinchSide,
        this.flinchIntensity,
        false,
        this.deathVariant,
      );

      this.rig.root.updateMatrixWorld(true);
      this.rig.chainAnchor.getWorldPosition(_anchorWorld);
      const rightX = Math.cos(this.yaw);
      const rightZ = -Math.sin(this.yaw);
      const fwdX = Math.sin(this.yaw);
      const fwdZ = Math.cos(this.yaw);
      this.flailHeadPos.lerp(
        _endPos.set(
          _anchorWorld.x + rightX * 0.75 + fwdX * 0.65,
          0.22,
          _anchorWorld.z + rightZ * 0.75 + fwdZ * 0.65,
        ),
        Math.min(1, 7 * dt),
      );
      this.flailHeadDir
        .set(rightX * 0.4 + fwdX * 0.7, -0.25, rightZ * 0.4 + fwdZ * 0.7)
        .normalize();
      updateTrisgalvisFlail(this.rig, this.flailHeadPos, this.flailHeadDir, 0.2, false);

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
      this.rig.dissolve.setProgress(dissolveProg, this.rig._time, 0);

      if (dissolveProg > 0 && dissolveProg < 1) {
        if (!this.deathDissolveStarted) {
          this.deathDissolveStarted = true;
          callbacks.onDeathDissolveStart?.(this.position.clone());
        }
        this.deathDustAccum += dt;
        if (this.deathDustAccum >= 0.028) {
          this.deathDustAccum = 0;
          callbacks.onDeathDissolveTick?.(this.sampleDeathPoints(), dissolveProg, false);
        }
        if (!this.deathFinalBurstFired && dissolveProg >= 0.94) {
          this.deathFinalBurstFired = true;
          callbacks.onDeathDissolveTick?.(this.sampleDeathPoints(), dissolveProg, true);
        }
      }
      return null;
    }

    // Slow posture decay when not recently pressured
    if (this.postureDecayDelay > 0) {
      this.postureDecayDelay = Math.max(0, this.postureDecayDelay - dt);
    } else if (this.posture > 0 && this.state !== 'staggered') {
      this.posture = Math.max(0, this.posture - 8.5 * dt);
    }

    const toPlayer = new THREE.Vector3().subVectors(playerPos, this.position).setY(0);
    const dist = toPlayer.length();
    const targetYaw = Math.atan2(toPlayer.x, toPlayer.z);
    const lookAngle = normalizeAngle(targetYaw - this.yaw);

    let phaseProgress = 0;
    let hitEvent: BossHitPlayerEvent | null = null;
    this.flailTrailActive = false;

    if (this.state === 'dormant') {
      updateTrisgalvisPose(this.rig, 'dormant', 0, false, lookAngle, dt);
      this.rig.root.updateMatrixWorld(true);
      this.rig.chainAnchor.getWorldPosition(_anchorWorld);
      this.flailHeadPos.set(_anchorWorld.x, Math.max(0.24, _anchorWorld.y - 1.7), _anchorWorld.z);
      this.flailHeadDir.set(0, -1, 0);
      updateTrisgalvisFlail(this.rig, this.flailHeadPos, this.flailHeadDir, 0.14, false);
      return null;
    }

    // Check Phase 2 transition at 50% HP
    if (
      !this.phase2Triggered &&
      this.hp <= this.maxHp * 0.5 &&
      (this.state === 'idle' || this.state === 'walk')
    ) {
      this.phase2Triggered = true;
      this.phase2 = true;
      this.state = 'phase2_roar';
      this.stateElapsed = 0;
      callbacks.onPhase2Roar(this.position.clone().setY(2.2));
    }

    if (this.state === 'phase2_roar') {
      phaseProgress = Math.min(1, this.stateElapsed / 1.35);
      if (this.stateElapsed >= 1.35) {
        this.state = 'idle';
        this.stateElapsed = 0;
        this.attackCooldown = 0.4;
      }
    } else if (this.state === 'staggered') {
      const stagDur = 4.2;
      phaseProgress = Math.min(1, this.stateElapsed / stagDur);
      if (!this.critInProgress && this.stateElapsed >= stagDur) {
        this.state = 'idle';
        this.stateElapsed = 0;
        this.attackCooldown = 0.55;
      }
    } else if (this.state === 'idle' || this.state === 'walk') {
      this.attackCooldown = Math.max(0, this.attackCooldown - dt * speedScale);

      if (!playerAlive) {
        this.state = 'idle';
      } else {
        // Turn toward Kurbads
        this.yaw += normalizeAngle(targetYaw - this.yaw) * Math.min(1, 6.4 * dt);

        if (this.attackCooldown <= 0 && dist <= 13.5) {
          const next = this.pickNextAttack(dist);
          this.state = next;
          this.stateElapsed = 0;
          this.resetAttackFlags();
        } else if (dist > 4.2) {
          this.state = 'walk';
          const walkSpeed = (this.phase2 ? 5.2 : 4.3) * tuning.bossSpeedScale;
          if (dist > 0.01) {
            this.position.addScaledVector(toPlayer.normalize(), walkSpeed * dt);
          }
        } else {
          this.state = 'idle';
        }
      }
    } else if (
      this.state === 'attack_chain_slam' ||
      this.state === 'attack_chain_combo' ||
      this.state === 'attack_sweep' ||
      this.state === 'attack_colossal_drop' ||
      this.state === 'attack_jump_slam' ||
      this.state === 'attack_ankle_stomp'
    ) {
      const spec = BOSS_ATTACKS[this.state];
      phaseProgress = Math.min(1, this.stateElapsed / spec.duration);

      const trackCutoff =
        this.state === 'attack_colossal_drop'
          ? 1.22
          : this.state === 'attack_jump_slam'
            ? 0.48
            : this.state === 'attack_chain_slam'
              ? 0.6
              : this.state === 'attack_chain_combo'
                ? 0.56
                : (spec.windows[0]?.start ?? 0.7) * 0.62;
      if (this.stateElapsed < trackCutoff) {
        this.yaw += normalizeAngle(targetYaw - this.yaw) * Math.min(1, 5.4 * dt);
      }

      if (this.state === 'attack_jump_slam') {
        if (this.stateElapsed >= 0.5 && !this.jumpTakeoffFired) {
          this.jumpTakeoffFired = true;
          this.jumpStartPos.copy(this.position);
          const dirX = dist > 0.01 ? toPlayer.x / dist : Math.sin(this.yaw);
          const dirZ = dist > 0.01 ? toPlayer.z / dist : Math.cos(this.yaw);
          const targetDist = Math.min(dist, 12.5);
          const clampedTarget = clampToPlayableBounds(
            this.position.x + dirX * targetDist,
            this.position.z + dirZ * targetDist,
            true,
          );
          this.jumpTargetPos.set(clampedTarget.x, 0, clampedTarget.z);
          const leapDist = Math.hypot(
            this.jumpTargetPos.x - this.jumpStartPos.x,
            this.jumpTargetPos.z - this.jumpStartPos.z,
          );
          this.jumpPeakHeight = THREE.MathUtils.clamp(3.6 + leapDist * 0.14, 3.6, 5.2);
          callbacks.onJumpTakeoff(this.position.clone());
        }

        if (this.stateElapsed >= 0.5 && this.stateElapsed < 1.28) {
          const airK = (this.stateElapsed - 0.5) / 0.78;
          const arc = computeBossJumpArc(airK, this.jumpPeakHeight);
          this.position.x = THREE.MathUtils.lerp(
            this.jumpStartPos.x,
            this.jumpTargetPos.x,
            arc.horizProgress,
          );
          this.position.z = THREE.MathUtils.lerp(
            this.jumpStartPos.z,
            this.jumpTargetPos.z,
            arc.horizProgress,
          );
          this.position.y = arc.y;
          callbacks.onColossalWarning(this.jumpTargetPos, airK);
        } else if (this.stateElapsed >= 1.28) {
          this.position.x = this.jumpTargetPos.x;
          this.position.z = this.jumpTargetPos.z;
          this.position.y = 0;
          callbacks.onColossalWarning(null, 0);
        } else {
          this.position.y = 0;
          callbacks.onColossalWarning(null, 0);
        }
      } else if (this.state === 'attack_colossal_drop' && this.stateElapsed < 1.58) {
        this.slamImpactOrigin.set(
          this.position.x + Math.sin(this.yaw) * 4.4,
          0.08,
          this.position.z + Math.cos(this.yaw) * 4.4,
        );
        callbacks.onColossalWarning(this.slamImpactOrigin, Math.min(1, this.stateElapsed / 1.58));
      } else {
        callbacks.onColossalWarning(null, 0);
      }

      if (!this.tellPlayed && this.stateElapsed >= spec.tellTime) {
        this.tellPlayed = true;
        callbacks.onTell(Boolean(spec.delayedTell));
      }

      // Check standard hit windows (sweep, colossal drop, jump slam, ankle stomp)
      for (let i = 0; i < spec.windows.length; i++) {
        const win = spec.windows[i];
        const forwardDist =
          this.state === 'attack_colossal_drop'
            ? 4.4
            : this.state === 'attack_jump_slam'
              ? 2.2
              : this.state === 'attack_ankle_stomp'
                ? 0.7
                : 3.2;
        if (this.stateElapsed >= win.start && this.stateElapsed <= win.end) {
          if (win.isSlam && !this.slamFired) {
            this.slamFired = true;
            const rawImpactX = this.position.x + Math.sin(this.yaw) * forwardDist;
            const rawImpactZ = this.position.z + Math.cos(this.yaw) * forwardDist;
            const clampedImpact = clampToPlayableBounds(rawImpactX, rawImpactZ, true);
            const impactPos = new THREE.Vector3(clampedImpact.x, 0.1, clampedImpact.z);
            this.slamImpactOrigin.copy(impactPos);
            const swDur = spec.expandingShockwave
              ? (spec.expandingShockwave.end - spec.expandingShockwave.start) / speedScale
              : 0.36;
            const swMinR = spec.expandingShockwave ? spec.expandingShockwave.minRadius : 0.55;
            if (this.state === 'attack_jump_slam') {
              callbacks.onJumpSlamLand(impactPos, win.shockwaveRadius ?? 9.6, swDur, swMinR);
            } else {
              callbacks.onSlamImpact(
                impactPos,
                win.shockwaveRadius ?? 4.6,
                this.state === 'attack_colossal_drop',
                swDur,
                swMinR,
              );
            }
          }

          if (!this.windowsHit.has(i) && playerAlive) {
            const hitArc = isHitInMeleeArc(
              { x: this.position.x, z: this.position.z },
              this.yaw,
              { x: playerPos.x, z: playerPos.z },
              win.range,
              win.halfAngle,
              0.55,
            );
            let hitLocalSlam = false;
            if (win.isSlam && win.shockwaveRadius && !spec.expandingShockwave) {
              const impactX = this.position.x + Math.sin(this.yaw) * forwardDist;
              const impactZ = this.position.z + Math.cos(this.yaw) * forwardDist;
              const slamDist = Math.hypot(playerPos.x - impactX, playerPos.z - impactZ);
              if (slamDist <= win.shockwaveRadius && playerPos.y < 0.48) hitLocalSlam = true;
            }
            const hitCloseDrop =
              Boolean(spec.expandingShockwave) && dist <= 4.4 && playerPos.y < 0.48;

            if (hitArc || hitLocalSlam || hitCloseDrop) {
              this.windowsHit.add(i);
              if (spec.expandingShockwave) {
                this.shockwaveRingHit = true;
              }
              hitEvent = {
                damage: win.damage,
                isSlam: Boolean(win.isSlam),
              };
            }
          }
        }
      }

      // Expanding jumpable shockwave ring for colossal drop
      const wave = spec.expandingShockwave;
      if (
        wave &&
        !this.shockwaveRingHit &&
        playerAlive &&
        this.stateElapsed >= wave.start &&
        this.stateElapsed <= wave.end
      ) {
        const k = (this.stateElapsed - wave.start) / (wave.end - wave.start);
        const outerR = THREE.MathUtils.lerp(wave.minRadius, wave.maxRadius, k);
        const innerR = Math.max(0, outerR - wave.bandWidth);
        if (
          isHitByShockwaveRing(
            { x: this.slamImpactOrigin.x, z: this.slamImpactOrigin.z },
            { x: playerPos.x, z: playerPos.z },
            playerPos.y,
            innerR,
            outerR,
          )
        ) {
          this.shockwaveRingHit = true;
          hitEvent = {
            damage: wave.damage,
            isSlam: true,
          };
        }
      }

      if (this.stateElapsed >= spec.duration) {
        callbacks.onColossalWarning(null, 0);
        this.state = 'idle';
        this.stateElapsed = 0;
        this.attackCooldown = (this.phase2 ? 0.44 : 0.62) + this.severedHeads.size * 0.14;
      }
    } else {
      callbacks.onColossalWarning(null, 0);
    }

    if (this.state !== 'attack_jump_slam' && this.position.y > 0) {
      this.position.y = Math.max(0, this.position.y - 18 * dt);
    }

    // Keep Trīsgalvis inside the boss stone ring
    const clamped = clampToPlayableBounds(this.position.x, this.position.z, true);
    this.position.x = clamped.x;
    this.position.z = clamped.z;

    const flinchNorm = this.hitFlinchTimer > 0 ? this.hitFlinchTimer / this.hitFlinchMax : 0;
    const recoil = Math.sin(flinchNorm * Math.PI) * (0.28 * this.flinchIntensity);
    const shudder = Math.sin(flinchNorm * Math.PI * 5) * (0.06 * this.flinchIntensity);

    this.rig.root.position.set(
      this.position.x + this.flinchDir.x * recoil - this.flinchDir.z * shudder,
      this.position.y,
      this.position.z + this.flinchDir.z * recoil + this.flinchDir.x * shudder,
    );
    this.rig.root.rotation.y = this.yaw;

    updateTrisgalvisPose(
      this.rig,
      this.state,
      phaseProgress,
      this.phase2,
      lookAngle,
      dt,
      flinchNorm,
      this.flinchSide,
      this.flinchIntensity,
      this.canBeCritted(playerPos),
    );

    // Drive world-space chained great-flail trajectory & drag-yank / sweep hit detection
    this.rig.root.updateMatrixWorld(true);
    this.rig.chainAnchor.getWorldPosition(_anchorWorld);
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let sagAmount = 0.14;
    let embedded = false;

    if (this.state === 'attack_chain_slam') {
      const t = this.stateElapsed;
      if (t < 0.72) {
        if (!this.flailRattlePlayed && t >= 0.14) {
          this.flailRattlePlayed = true;
          callbacks.onChainRattle();
        }
        if (t < 0.6) {
          const targetRange = THREE.MathUtils.clamp(dist, 4.5, 11.8);
          const tx = clampToPlayableBounds(
            this.position.x + fwdX * targetRange,
            this.position.z + fwdZ * targetRange,
            true,
          );
          this.flailTargetPos.set(tx.x, 0.24, tx.z);
        }
        const whirlAng = this.yaw - t * 11.5;
        this.flailHeadPos.set(
          _anchorWorld.x + Math.sin(whirlAng) * 1.9,
          Math.max(1.2, _anchorWorld.y + 0.55 + Math.cos(t * 11.5) * 0.65),
          _anchorWorld.z + Math.cos(whirlAng) * 1.9,
        );
        this.flailHeadDir.subVectors(this.flailHeadPos, _anchorWorld).normalize();
        sagAmount = 0.08;
      } else if (t < 0.92) {
        const k = (t - 0.72) / 0.2;
        const whirlEnd = _flailStartArc.set(
          _anchorWorld.x + rightX * 1.4,
          _anchorWorld.y + 0.9,
          _anchorWorld.z + rightZ * 1.4,
        );
        this.flailHeadPos.lerpVectors(whirlEnd, this.flailTargetPos, k);
        this.flailHeadPos.y += Math.sin(k * Math.PI) * 1.1;
        this.flailHeadDir.subVectors(this.flailHeadPos, _anchorWorld).normalize();
        this.flailTrailActive = true;
        sagAmount = 0.06;
      } else if (t < 1.38) {
        this.flailHeadPos.copy(this.flailTargetPos);
        this.flailHeadDir.set(fwdX, 0, fwdZ);
        embedded = true;
        sagAmount = 0.28;
      } else if (t < 2.02) {
        if (!this.flailScrapePlayed) {
          this.flailScrapePlayed = true;
          callbacks.onChainScrape();
        }
        const k = (t - 1.38) / 0.64;
        const yankK = k * (0.35 + 0.65 * k);
        _endPos.set(
          this.position.x + fwdX * 2.1 + rightX * 1.1,
          0.24,
          this.position.z + fwdZ * 2.1 + rightZ * 1.1,
        );
        this.flailHeadPos.lerpVectors(this.flailTargetPos, _endPos, yankK);
        _dragDir.subVectors(_endPos, this.flailTargetPos).setY(0).normalize();
        this.flailHeadDir.copy(_anchorWorld).sub(this.flailHeadPos).normalize();
        this.flailTrailActive = true;
        sagAmount = 0.1;

        this.flailDragSparkTimer += dt;
        if (this.flailDragSparkTimer >= 0.032) {
          this.flailDragSparkTimer = 0;
          callbacks.onChainDragSpark(this.flailHeadPos.clone(), _dragDir.clone());
        }

        if (!this.flailDragHit && playerAlive && t <= 1.98) {
          const dHead = Math.hypot(
            playerPos.x - this.flailHeadPos.x,
            playerPos.z - this.flailHeadPos.z,
          );
          if (dHead <= 1.35 && playerPos.y < 0.45) {
            this.flailDragHit = true;
            hitEvent = { damage: 28, isSlam: false };
          }
        }
      } else {
        const k = (t - 2.02) / 0.33;
        _endPos.set(_anchorWorld.x, Math.max(0.32, _anchorWorld.y - 2.0), _anchorWorld.z);
        this.flailHeadPos.lerp(_endPos, Math.min(1, 10 * dt + k * 0.25));
        this.flailHeadDir.set(0, -1, 0);
        sagAmount = 0.14;
      }

      if (t >= 0.9 && t <= 0.98) {
        if (!this.slamFired) {
          this.slamFired = true;
          callbacks.onChainSlamImpact(this.flailTargetPos.clone());
        }
        if (!this.flailSlamHit && playerAlive) {
          const dSlam = Math.hypot(
            playerPos.x - this.flailTargetPos.x,
            playerPos.z - this.flailTargetPos.z,
          );
          if (dSlam <= 2.6 && playerPos.y < 0.55) {
            this.flailSlamHit = true;
            hitEvent = { damage: 44, isSlam: true };
          }
        }
      }
    } else if (this.state === 'attack_chain_combo') {
      const t = this.stateElapsed;
      if (t < 0.58) {
        if (!this.flailRattlePlayed && t >= 0.12) {
          this.flailRattlePlayed = true;
          callbacks.onChainRattle();
        }
        const targetRange = THREE.MathUtils.clamp(dist, 5.2, 9.5);
        const tx = clampToPlayableBounds(
          this.position.x + fwdX * targetRange,
          this.position.z + fwdZ * targetRange,
          true,
        );
        this.flailTargetPos.set(tx.x, 0.24, tx.z);
        const whirlAng = this.yaw - t * 12;
        this.flailHeadPos.set(
          _anchorWorld.x + Math.sin(whirlAng) * 1.9,
          Math.max(1.2, _anchorWorld.y + 0.5),
          _anchorWorld.z + Math.cos(whirlAng) * 1.9,
        );
        this.flailHeadDir.subVectors(this.flailHeadPos, _anchorWorld).normalize();
        sagAmount = 0.08;
      } else if (t < 0.88) {
        const k = (t - 0.58) / 0.3;
        _flailStartArc.set(
          _anchorWorld.x + rightX * 1.5,
          _anchorWorld.y + 0.8,
          _anchorWorld.z + rightZ * 1.5,
        );
        this.flailHeadPos.lerpVectors(_flailStartArc, this.flailTargetPos, k);
        this.flailHeadPos.y += Math.sin(k * Math.PI) * 1.05;
        this.flailHeadDir.subVectors(this.flailHeadPos, _anchorWorld).normalize();
        this.flailTrailActive = true;
        sagAmount = 0.06;
      } else if (t < 1.32) {
        this.flailHeadPos.copy(this.flailTargetPos);
        this.flailHeadDir.set(fwdX, 0, fwdZ);
        embedded = true;
        sagAmount = 0.28;
      } else if (t < 1.98) {
        if (!this.flailScrapePlayed) {
          this.flailScrapePlayed = true;
          callbacks.onChainScrape();
        }
        const k = (t - 1.32) / 0.66;
        const sweepRadius = THREE.MathUtils.clamp(
          Math.hypot(
            this.flailTargetPos.x - this.position.x,
            this.flailTargetPos.z - this.position.z,
          ),
          5.5,
          9.5,
        );
        const startAng = Math.atan2(
          this.flailTargetPos.x - this.position.x,
          this.flailTargetPos.z - this.position.z,
        );
        const relStart = THREE.MathUtils.clamp(normalizeAngle(startAng - this.yaw), -0.6, 0.8);
        const sweepAng = this.yaw + relStart - k * Math.PI * 1.16;
        this.flailHeadPos.set(
          this.position.x + Math.sin(sweepAng) * sweepRadius,
          0.42,
          this.position.z + Math.cos(sweepAng) * sweepRadius,
        );
        this.flailHeadDir.subVectors(this.flailHeadPos, _anchorWorld).normalize();
        this.flailTrailActive = true;
        sagAmount = 0.14;

        _dragDir.set(-Math.cos(sweepAng), 0, Math.sin(sweepAng));
        this.flailDragSparkTimer += dt;
        if (this.flailDragSparkTimer >= 0.032) {
          this.flailDragSparkTimer = 0;
          callbacks.onChainDragSpark(this.flailHeadPos.clone(), _dragDir.clone());
        }

        if (!this.flailSweepHit && playerAlive && t >= 1.4 && t <= 1.94) {
          const dHead = Math.hypot(
            playerPos.x - this.flailHeadPos.x,
            playerPos.z - this.flailHeadPos.z,
          );
          const pAng = Math.atan2(playerPos.x - this.position.x, playerPos.z - this.position.z);
          const sweptLine =
            dist >= 2.2 &&
            dist <= sweepRadius + 1.0 &&
            Math.abs(normalizeAngle(pAng - sweepAng)) < 0.36;
          if ((dHead <= 1.65 || sweptLine) && playerPos.y < 0.88) {
            this.flailSweepHit = true;
            hitEvent = { damage: 38, isSlam: false };
          }
        }
      } else {
        _endPos.set(_anchorWorld.x, Math.max(0.32, _anchorWorld.y - 2.0), _anchorWorld.z);
        this.flailHeadPos.lerp(_endPos, Math.min(1, 9 * dt));
        this.flailHeadDir.set(0, -1, 0);
        sagAmount = 0.14;
      }

      if (t >= 0.86 && t <= 0.94) {
        if (!this.slamFired) {
          this.slamFired = true;
          callbacks.onChainSlamImpact(this.flailTargetPos.clone());
        }
        if (!this.flailSlamHit && playerAlive) {
          const dSlam = Math.hypot(
            playerPos.x - this.flailTargetPos.x,
            playerPos.z - this.flailTargetPos.z,
          );
          if (dSlam <= 2.5 && playerPos.y < 0.55) {
            this.flailSlamHit = true;
            hitEvent = { damage: 40, isSlam: true };
          }
        }
      }
    } else if (this.state === 'attack_sweep') {
      const t = this.stateElapsed;
      if (t < 0.68) {
        if (!this.flailRattlePlayed && t >= 0.14) {
          this.flailRattlePlayed = true;
          callbacks.onChainRattle();
        }
        const ang = this.yaw + 1.45;
        this.flailHeadPos.set(
          this.position.x + Math.sin(ang) * 4.2,
          1.4,
          this.position.z + Math.cos(ang) * 4.2,
        );
        this.flailHeadDir.subVectors(this.flailHeadPos, _anchorWorld).normalize();
        sagAmount = 0.12;
      } else if (t < 1.04) {
        const k = (t - 0.68) / 0.36;
        const ang = THREE.MathUtils.lerp(this.yaw + 1.45, this.yaw - 1.55, k);
        this.flailHeadPos.set(
          this.position.x + Math.sin(ang) * 7.2,
          0.78,
          this.position.z + Math.cos(ang) * 7.2,
        );
        this.flailHeadDir.subVectors(this.flailHeadPos, _anchorWorld).normalize();
        this.flailTrailActive = true;
        sagAmount = 0.12;

        _dragDir.set(-Math.cos(ang), 0, Math.sin(ang));
        this.flailDragSparkTimer += dt;
        if (this.flailDragSparkTimer >= 0.036) {
          this.flailDragSparkTimer = 0;
          callbacks.onChainDragSpark(this.flailHeadPos.clone(), _dragDir.clone());
        }
      } else {
        _endPos.set(_anchorWorld.x, Math.max(0.32, _anchorWorld.y - 2.0), _anchorWorld.z);
        this.flailHeadPos.lerp(_endPos, Math.min(1, 9 * dt));
        this.flailHeadDir.set(0, -1, 0);
        sagAmount = 0.16;
      }
    } else if (this.state === 'attack_colossal_drop') {
      const t = this.stateElapsed;
      _endPos.set(this.position.x + fwdX * 4.4, 0.24, this.position.z + fwdZ * 4.4);
      if (t < 1.32) {
        if (!this.flailRattlePlayed && t >= 0.22) {
          this.flailRattlePlayed = true;
          callbacks.onChainRattle();
        }
        this.flailHeadPos.set(
          _anchorWorld.x - fwdX * 0.4,
          _anchorWorld.y + 1.25,
          _anchorWorld.z - fwdZ * 0.4,
        );
        this.flailHeadDir.set(-fwdX, 0.65, -fwdZ).normalize();
        sagAmount = 0.05;
      } else if (t < 1.58) {
        const k = (t - 1.32) / 0.26;
        _flailStartArc.set(
          _anchorWorld.x - fwdX * 0.4,
          _anchorWorld.y + 1.25,
          _anchorWorld.z - fwdZ * 0.4,
        );
        this.flailHeadPos.lerpVectors(_flailStartArc, _endPos, k);
        this.flailHeadDir.set(fwdX, -0.7, fwdZ).normalize();
        this.flailTrailActive = true;
        sagAmount = 0.04;
      } else if (t < 2.62) {
        this.flailHeadPos.copy(_endPos);
        this.flailHeadDir.set(fwdX, 0, fwdZ);
        embedded = true;
        sagAmount = 0.14;
      } else {
        _flailStartArc.set(_anchorWorld.x, Math.max(0.32, _anchorWorld.y - 2.0), _anchorWorld.z);
        this.flailHeadPos.lerpVectors(_endPos, _flailStartArc, (t - 2.62) / 0.48);
        this.flailHeadDir.set(0, -1, 0);
        sagAmount = 0.14;
      }
    } else if (this.state === 'attack_jump_slam') {
      const t = this.stateElapsed;
      const clampedImpact = clampToPlayableBounds(
        this.jumpTargetPos.x + fwdX * 2.2,
        this.jumpTargetPos.z + fwdZ * 2.2,
        true,
      );
      _endPos.set(clampedImpact.x, 0.24, clampedImpact.z);
      if (t < 0.5) {
        this.flailHeadPos.set(
          _anchorWorld.x - fwdX * 1.0 + rightX * 1.1,
          Math.max(0.32, _anchorWorld.y - 0.85),
          _anchorWorld.z - fwdZ * 1.0 + rightZ * 1.1,
        );
        this.flailHeadDir.subVectors(this.flailHeadPos, _anchorWorld).normalize();
        sagAmount = 0.14;
      } else if (t < 1.05) {
        if (!this.flailRattlePlayed && t >= 0.6) {
          this.flailRattlePlayed = true;
          callbacks.onChainRattle();
        }
        this.flailHeadPos.set(
          _anchorWorld.x - fwdX * 0.6 + rightX * 0.5,
          _anchorWorld.y + 1.4,
          _anchorWorld.z - fwdZ * 0.6 + rightZ * 0.5,
        );
        this.flailHeadDir.set(-fwdX, 0.72, -fwdZ).normalize();
        sagAmount = 0.05;
      } else if (t < 1.28) {
        const k = (t - 1.05) / 0.23;
        _flailStartArc.set(
          _anchorWorld.x - fwdX * 0.6 + rightX * 0.5,
          _anchorWorld.y + 1.4,
          _anchorWorld.z - fwdZ * 0.6 + rightZ * 0.5,
        );
        this.flailHeadPos.lerpVectors(_flailStartArc, _endPos, k);
        this.flailHeadDir.set(fwdX, -0.78, fwdZ).normalize();
        this.flailTrailActive = true;
        sagAmount = 0.04;
      } else if (t < 2.02) {
        this.flailHeadPos.set(this.slamImpactOrigin.x, 0.24, this.slamImpactOrigin.z);
        this.flailHeadDir.set(fwdX, 0, fwdZ);
        embedded = true;
        sagAmount = 0.16;
      } else {
        _flailStartArc.set(_anchorWorld.x, Math.max(0.32, _anchorWorld.y - 2.0), _anchorWorld.z);
        this.flailHeadPos.lerpVectors(_endPos, _flailStartArc, (t - 2.02) / 0.43);
        this.flailHeadDir.set(0, -1, 0);
        sagAmount = 0.14;
      }
    } else {
      // Idle / walk / staggered / ankle stomp: flail hangs naturally with subtle step sway
      const walkFreq = this.phase2 ? 5.8 : 5.0;
      const sway =
        this.state === 'walk'
          ? Math.sin(this.rig._time * walkFreq) * 0.35
          : Math.sin(this.rig._time * 1.8) * 0.12;
      _endPos.set(
        _anchorWorld.x + rightX * sway,
        Math.max(0.24, _anchorWorld.y - 1.95),
        _anchorWorld.z + rightZ * sway,
      );
      this.flailHeadPos.lerp(_endPos, Math.min(1, 16 * dt));
      this.flailHeadDir.set(rightX * sway * 0.25, -1, rightZ * sway * 0.25).normalize();
      sagAmount = this.state === 'staggered' ? 0.22 : 0.12;
    }

    updateTrisgalvisFlail(this.rig, this.flailHeadPos, this.flailHeadDir, sagAmount, embedded);

    if (this.severedHeads.size > 0 && callbacks.onCauterizedStumpEmber) {
      this.stumpSmokeAccum += dt;
      if (this.stumpSmokeAccum >= 0.16) {
        this.stumpSmokeAccum = 0;
        for (const slot of this.severedHeads) {
          this.rig.headStumps[slot].getWorldPosition(_stumpWorld);
          _stumpWorld.y += 0.14;
          callbacks.onCauterizedStumpEmber(_stumpWorld.clone());
        }
      }
    }

    if (hitEvent) {
      hitEvent.damage = Math.max(1, Math.round(hitEvent.damage * this.getDamageWeakeningScale()));
    }

    return hitEvent;
  }
}
