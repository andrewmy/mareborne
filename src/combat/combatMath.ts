import type { CombatTuning } from './tuning.ts';

export type DefenseOutcome = 'deflect' | 'block' | 'guard_break' | 'hit';

export interface DefenseEvaluation {
  outcome: DefenseOutcome;
  hpDamage: number;
  staminaCost: number;
  attackerPostureDamage: number;
}

export interface Vec2 {
  x: number;
  z: number;
}

export type ShrineKind = 'mare' | 'witch';
export type ShrineAction = 'interact' | 'strike';

export interface ShrineResolution {
  outcome: 'mare_blessed' | 'witch_trap' | 'witch_exposed' | 'mare_desecrated';
  mareChargesDelta: number;
  hpDamage: number;
  witchChillDuration: number;
  discernmentBonus: number;
  closeOtherShrine: boolean;
  desecratedRun: boolean;
}

export type BufferedAction =
  | 'attack_light'
  | 'attack_heavy'
  | 'roll'
  | 'jump'
  | 'heal'
  | 'mare_call';

interface BufferedEntry {
  action: BufferedAction;
  timestamp: number;
}

/**
 * Checks whether the current elapsed time within a dodge roll grants invincibility frames.
 */
export function isInIFrames(rollElapsed: number, tuning: CombatTuning): boolean {
  return rollElapsed >= tuning.rollIFramesStart && rollElapsed <= tuning.rollIFramesEnd;
}

/**
 * Resolves an incoming attack against the player's current guard state and stamina.
 */
export function evaluateDefense(
  guardElapsed: number,
  isGuarding: boolean,
  incomingDamage: number,
  stamina: number,
  tuning: CombatTuning,
): DefenseEvaluation {
  if (!isGuarding) {
    return {
      outcome: 'hit',
      hpDamage: incomingDamage,
      staminaCost: 0,
      attackerPostureDamage: 0,
    };
  }

  if (guardElapsed <= tuning.deflectWindow) {
    return {
      outcome: 'deflect',
      hpDamage: 0,
      staminaCost: 8,
      attackerPostureDamage: 28,
    };
  }

  const blockCost = Math.round(incomingDamage * 0.75);
  if (stamina > blockCost) {
    return {
      outcome: 'block',
      hpDamage: Math.round(incomingDamage * 0.2),
      staminaCost: blockCost,
      attackerPostureDamage: 0,
    };
  }

  return {
    outcome: 'guard_break',
    hpDamage: Math.round(incomingDamage * 0.45),
    staminaCost: stamina,
    attackerPostureDamage: 0,
  };
}

/**
 * Normalizes an angle difference into [-PI, PI].
 */
export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Checks whether a target circle lies within a 2D melee swing arc oriented along attackerYaw
 * (where yaw = 0 faces +Z, matching Three.js Math.sin(yaw), Math.cos(yaw)).
 */
export function isHitInMeleeArc(
  attackerPos: Vec2,
  attackerYaw: number,
  targetPos: Vec2,
  range: number,
  halfAngleRad: number,
  targetRadius: number,
): boolean {
  const dx = targetPos.x - attackerPos.x;
  const dz = targetPos.z - attackerPos.z;
  const distSq = dx * dx + dz * dz;
  const effectiveRange = range + targetRadius;
  if (distSq > effectiveRange * effectiveRange) {
    return false;
  }

  const dist = Math.sqrt(distSq);
  // Point-blank overlap inside target radius always connects
  if (dist <= targetRadius + 0.15) {
    return true;
  }

  const angleToTarget = Math.atan2(dx, dz);
  const diff = Math.abs(normalizeAngle(angleToTarget - attackerYaw));
  // Expand angular tolerance slightly by the target's angular radius at this distance
  const angularMargin = Math.asin(Math.min(0.95, targetRadius / dist));
  return diff <= halfAngleRad + angularMargin;
}

/**
 * Short-lived input buffer so actions pressed just before a recovery window ends fire cleanly.
 */
export class InputBuffer {
  private entries: BufferedEntry[] = [];

  push(action: BufferedAction, now: number): void {
    // Keep most recent timestamp for the same action
    this.entries = this.entries.filter((e) => e.action !== action);
    this.entries.push({ action, timestamp: now });
  }

  consume(
    allowedActions: readonly BufferedAction[],
    now: number,
    windowSec: number,
  ): BufferedAction | null {
    // Prune expired entries first
    this.entries = this.entries.filter((e) => now - e.timestamp <= windowSec);

    // Search newest-first among allowed actions
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const entry = this.entries[i];
      if (allowedActions.includes(entry.action)) {
        this.entries.splice(i, 1);
        return entry.action;
      }
    }
    return null;
  }

  clear(): void {
    this.entries = [];
  }
}

/**
 * Resolves interacting with or striking one of the two pre-arena wayside shrines.
 * Prevents brute-force hitting both shrines by penalizing desecration of Mare's sign.
 */
export function resolveShrineAction(
  shrineKind: ShrineKind,
  action: ShrineAction,
): ShrineResolution {
  if (shrineKind === 'mare' && action === 'interact') {
    return {
      outcome: 'mare_blessed',
      mareChargesDelta: 1,
      hpDamage: 0,
      witchChillDuration: 0,
      discernmentBonus: 0,
      closeOtherShrine: false,
      desecratedRun: false,
    };
  }

  if (shrineKind === 'witch' && action === 'interact') {
    return {
      outcome: 'witch_trap',
      mareChargesDelta: 0,
      hpDamage: 25,
      witchChillDuration: 22,
      discernmentBonus: 0,
      closeOtherShrine: true,
      desecratedRun: false,
    };
  }

  if (shrineKind === 'witch' && action === 'strike') {
    return {
      outcome: 'witch_exposed',
      mareChargesDelta: 0,
      hpDamage: 0,
      witchChillDuration: 0,
      discernmentBonus: 0.15,
      closeOtherShrine: false,
      desecratedRun: false,
    };
  }

  // Mare shrine struck recklessly: desecrates the blessing
  return {
    outcome: 'mare_desecrated',
    mareChargesDelta: 0,
    hpDamage: 0,
    witchChillDuration: 0,
    discernmentBonus: 0,
    closeOtherShrine: true,
    desecratedRun: true,
  };
}

export const ARENA_RADIUS = 17.8;
export const CORRIDOR_HALF_WIDTH = 5.6;
export const CORRIDOR_MIN_Z = 17.0;
export const CORRIDOR_MAX_Z = 32.0;

/**
 * Clamps world (x, z) coordinates to either the locked boss stone ring
 * or the combined stone ring + approach corridor before entering the boss gate.
 */
export function clampToPlayableBounds(x: number, z: number, arenaLocked: boolean): Vec2 {
  if (arenaLocked) {
    const distSq = x * x + z * z;
    if (distSq > ARENA_RADIUS * ARENA_RADIUS) {
      const dist = Math.sqrt(distSq);
      return {
        x: (x / dist) * ARENA_RADIUS,
        z: (z / dist) * ARENA_RADIUS,
      };
    }
    return { x, z };
  }

  // Approach corridor: z in [CORRIDOR_MIN_Z, CORRIDOR_MAX_Z], |x| <= CORRIDOR_HALF_WIDTH
  if (z >= CORRIDOR_MIN_Z) {
    const clampedZ = Math.min(CORRIDOR_MAX_Z, z);
    const clampedX = Math.max(-CORRIDOR_HALF_WIDTH, Math.min(CORRIDOR_HALF_WIDTH, x));
    return { x: clampedX, z: clampedZ };
  }

  // Inside stone ring while unlocked
  const distSq = x * x + z * z;
  if (distSq > ARENA_RADIUS * ARENA_RADIUS) {
    // Allow smooth passage through the threshold doorway around x in [-3.0, 3.0], z > 14.5
    if (z > 14.5 && Math.abs(x) <= 3.0) {
      return { x, z };
    }
    const dist = Math.sqrt(distSq);
    return {
      x: (x / dist) * ARENA_RADIUS,
      z: (z / dist) * ARENA_RADIUS,
    };
  }
  return { x, z };
}

/**
 * Checks whether a target lies inside a traveling ground shockwave ring band
 * and is low enough to be hit (jumping above jumpClearHeight avoids the shockwave).
 */
export function isHitByShockwaveRing(
  origin: Vec2,
  targetPos: Vec2,
  targetY: number,
  innerRadius: number,
  outerRadius: number,
  jumpClearHeight = 0.42,
): boolean {
  if (targetY >= jumpClearHeight) {
    return false;
  }
  const dist = Math.hypot(targetPos.x - origin.x, targetPos.z - origin.z);
  return dist >= innerRadius && dist <= outerRadius;
}

/**
 * Computes normalized vertical height and horizontal travel progress for Trīsgalvis's leaping slam.
 * Uses an asymmetric arc peaking at airProgress = 0.62 followed by a steep plunge.
 */
export function computeBossJumpArc(
  airProgress: number,
  peakHeight: number,
): { y: number; horizProgress: number } {
  const p = Math.max(0, Math.min(1, airProgress));
  if (p === 0) {
    return { y: 0, horizProgress: 0 };
  }
  if (p === 1) {
    return { y: 0, horizProgress: 1 };
  }

  const apex = 0.62;
  let y: number;
  if (p <= apex) {
    y = peakHeight * Math.sin((p / apex) * Math.PI * 0.5);
  } else {
    const d = (p - apex) / (1 - apex);
    y = peakHeight * (1 - d * d * d);
  }

  return {
    y,
    horizProgress: Math.pow(p, 0.78),
  };
}

/**
 * Separates two overlapping horizontal body circles, weighting push-out so heavy bosses
 * remain largely immovable while Kurbads slides cleanly around flanks.
 */
export function separateCircles(
  posA: Vec2,
  radiusA: number,
  posB: Vec2,
  radiusB: number,
  weightA = 0.8,
): { a: Vec2; b: Vec2; separated: boolean } {
  const minDist = radiusA + radiusB;
  const dx = posA.x - posB.x;
  const dz = posA.z - posB.z;
  const distSq = dx * dx + dz * dz;

  if (distSq >= minDist * minDist) {
    return {
      a: { x: posA.x, z: posA.z },
      b: { x: posB.x, z: posB.z },
      separated: false,
    };
  }

  let nx = 0;
  let nz = 1;
  let dist = 0;
  if (distSq > 0.00000001) {
    dist = Math.sqrt(distSq);
    nx = dx / dist;
    nz = dz / dist;
  }

  const overlap = minDist - dist;
  const weightB = 1 - weightA;

  return {
    a: {
      x: posA.x + nx * overlap * weightA,
      z: posA.z + nz * overlap * weightA,
    },
    b: {
      x: posB.x - nx * overlap * weightB,
      z: posB.z - nz * overlap * weightB,
    },
    separated: true,
  };
}

export type MareHeadTearReason = 'staggered' | 'slam_recovery' | 'posture_break' | 'none';

export interface MareKickEvaluationInput {
  bossState: string;
  bossStateElapsed: number;
  bossPosture: number;
  bossMaxPosture: number;
  kickPostureDamage: number;
  severedHeadCount: number;
  calledDuringOpening: boolean;
  isLethal?: boolean;
}

export interface MareKickEvaluation {
  tearsHead: boolean;
  reason: MareHeadTearReason;
  breaksPosture: boolean;
}

/**
 * Returns true while Trīsgalvis is bowed forward in heavy slam recovery with his heads lowered.
 */
export function isBossBowedInSlamRecovery(bossState: string, bossStateElapsed: number): boolean {
  switch (bossState) {
    case 'attack_colossal_drop':
      return bossStateElapsed >= 1.55 && bossStateElapsed <= 2.65;
    case 'attack_jump_slam':
      return bossStateElapsed >= 1.25 && bossStateElapsed <= 2.05;
    case 'attack_chain_slam':
      return bossStateElapsed >= 0.9 && bossStateElapsed <= 1.48;
    case 'attack_chain_combo':
      return bossStateElapsed >= 0.86 && bossStateElapsed <= 1.36;
    default:
      return false;
  }
}

/**
 * Evaluates whether Mother Mare's hind-leg head kick tears off one of Trīsgalvis's heads.
 */
export function evaluateMareHeadKick(input: MareKickEvaluationInput): MareKickEvaluation {
  const maxNonLethalHeads = input.isLethal ? 3 : 2;
  const canSever = input.severedHeadCount < maxNonLethalHeads;
  const breaksPosture =
    input.bossState !== 'staggered' &&
    input.bossPosture + input.kickPostureDamage >= input.bossMaxPosture;

  let reason: MareHeadTearReason = 'none';
  if (input.bossState === 'staggered') {
    reason = 'staggered';
  } else if (
    isBossBowedInSlamRecovery(input.bossState, input.bossStateElapsed) ||
    input.calledDuringOpening
  ) {
    reason = 'slam_recovery';
  } else if (breaksPosture) {
    reason = 'posture_break';
  }

  const tearsHead = canSever && reason !== 'none';
  return {
    tearsHead,
    reason: tearsHead ? reason : 'none',
    breaksPosture,
  };
}

export type HitFeedbackKind = 'sparks' | 'blood_spray' | 'crit_blood_spray';

/**
 * Classifies hit impact VFX weight: light/low-damage hits emit sparks, heavy/high-damage hits
 * emit a focused blood spray, and critical hits emit an amplified blood spray.
 */
export function classifyHitFeedback(
  damage: number,
  heavy: boolean,
  crit: boolean,
): HitFeedbackKind {
  if (crit) return 'crit_blood_spray';
  if (heavy || damage >= 75) return 'blood_spray';
  return 'sparks';
}
