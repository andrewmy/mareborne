import { describe, it, expect } from 'vitest';
import { createTuning } from '../tuning.ts';
import {
  ARENA_RADIUS,
  CORRIDOR_HALF_WIDTH,
  CORRIDOR_MAX_Z,
  InputBuffer,
  clampToPlayableBounds,
  classifyHitFeedback,
  computeBossJumpArc,
  evaluateDefense,
  evaluateMareHeadKick,
  isBossBowedInSlamRecovery,
  isHitByShockwaveRing,
  isHitInMeleeArc,
  isInIFrames,
  resolveShrineAction,
  separateCircles,
} from '../combatMath.ts';

describe('isInIFrames', () => {
  const tuning = createTuning();

  it('returns false before i-frames start and after they end', () => {
    expect(isInIFrames(-0.001, tuning)).toBe(false);
    expect(isInIFrames(0.341, tuning)).toBe(false);
    expect(isInIFrames(0.44, tuning)).toBe(false);
  });

  it('returns true inclusively from frame 0 through i-frame end', () => {
    expect(isInIFrames(0.0, tuning)).toBe(true);
    expect(isInIFrames(0.18, tuning)).toBe(true);
    expect(isInIFrames(0.34, tuning)).toBe(true);
  });
});

describe('evaluateDefense', () => {
  const tuning = createTuning();

  it('returns full hit when not guarding', () => {
    expect(evaluateDefense(0.05, false, 40, 100, tuning)).toEqual({
      outcome: 'hit',
      hpDamage: 40,
      staminaCost: 0,
      attackerPostureDamage: 0,
    });
  });

  it('deflects cleanly inside the deflect window with posture damage', () => {
    expect(evaluateDefense(0.12, true, 40, 100, tuning)).toEqual({
      outcome: 'deflect',
      hpDamage: 0,
      staminaCost: 8,
      attackerPostureDamage: 28,
    });
  });

  it('blocks with chip damage and stamina drain past deflect window', () => {
    expect(evaluateDefense(0.35, true, 40, 80, tuning)).toEqual({
      outcome: 'block',
      hpDamage: 8,
      staminaCost: 30,
      attackerPostureDamage: 0,
    });
  });

  it('triggers guard break when stamina cannot cover block cost', () => {
    expect(evaluateDefense(0.35, true, 40, 20, tuning)).toEqual({
      outcome: 'guard_break',
      hpDamage: 18,
      staminaCost: 20,
      attackerPostureDamage: 0,
    });
  });
});

describe('isHitInMeleeArc', () => {
  it('hits target directly in front within range', () => {
    expect(isHitInMeleeArc({ x: 0, z: 0 }, 0, { x: 0, z: 2.4 }, 2.6, 0.9, 0.7)).toBe(true);
  });

  it('accounts for targetRadius at edge of range', () => {
    expect(isHitInMeleeArc({ x: 0, z: 0 }, 0, { x: 0, z: 3.1 }, 2.6, 0.9, 0.7)).toBe(true);
  });

  it('misses target behind attacker', () => {
    expect(isHitInMeleeArc({ x: 0, z: 0 }, 0, { x: 0, z: -2.2 }, 2.6, 0.9, 0.7)).toBe(false);
  });

  it('misses target out of range', () => {
    expect(isHitInMeleeArc({ x: 0, z: 0 }, 0, { x: 0, z: 4.5 }, 2.6, 0.9, 0.7)).toBe(false);
  });
});

describe('InputBuffer', () => {
  it('consumes newest valid buffered action within window', () => {
    const buffer = new InputBuffer();
    buffer.push('attack_light', 1.0);
    buffer.push('roll', 1.05);

    const consumed = buffer.consume(['attack_light', 'roll'], 1.15, 0.18);
    expect(consumed).toBe('roll');

    // Remaining action still available if within window
    const next = buffer.consume(['attack_light'], 1.16, 0.18);
    expect(next).toBe('attack_light');
  });

  it('drops expired actions outside window', () => {
    const buffer = new InputBuffer();
    buffer.push('heal', 2.0);
    expect(buffer.consume(['heal'], 2.25, 0.18)).toBeNull();
  });

  it('preserves buffered roll across the default 0.28s inputBufferWindow', () => {
    const tuning = createTuning();
    const buffer = new InputBuffer();
    buffer.push('roll', 1.0);
    expect(buffer.consume(['roll'], 1.26, tuning.inputBufferWindow)).toBe('roll');
  });
});

describe('resolveShrineAction', () => {
  it('grants Mare blessing on interact and leaves the other shrine intact', () => {
    const res = resolveShrineAction('mare', 'interact');
    expect(res.outcome).toBe('mare_blessed');
    expect(res.mareChargesDelta).toBe(1);
    expect(res.closeOtherShrine).toBe(false);
    expect(res.desecratedRun).toBe(false);
  });

  it('triggers witch trap on interact with damage and chill debuff', () => {
    const res = resolveShrineAction('witch', 'interact');
    expect(res.outcome).toBe('witch_trap');
    expect(res.hpDamage).toBe(25);
    expect(res.witchChillDuration).toBeGreaterThan(0);
    expect(res.closeOtherShrine).toBe(true);
  });

  it('exposes witch safely on strike and preserves Mare shrine', () => {
    const res = resolveShrineAction('witch', 'strike');
    expect(res.outcome).toBe('witch_exposed');
    expect(res.discernmentBonus).toBeCloseTo(0.15);
    expect(res.closeOtherShrine).toBe(false);
  });

  it('penalizes reckless strike on Mare shrine (anti-cheese)', () => {
    const res = resolveShrineAction('mare', 'strike');
    expect(res.outcome).toBe('mare_desecrated');
    expect(res.mareChargesDelta).toBe(0);
    expect(res.desecratedRun).toBe(true);
    expect(res.closeOtherShrine).toBe(true);
  });
});

describe('clampToPlayableBounds', () => {
  it('clamps inside circular arena when locked', () => {
    const clamped = clampToPlayableBounds(20, 0, true);
    expect(clamped.x).toBeCloseTo(ARENA_RADIUS);
    expect(clamped.z).toBeCloseTo(0);
  });

  it('clamps inside approach corridor when unlocked', () => {
    const clamped = clampToPlayableBounds(10, 36, false);
    expect(clamped.x).toBe(CORRIDOR_HALF_WIDTH);
    expect(clamped.z).toBe(CORRIDOR_MAX_Z);
  });

  it('allows smooth passage through threshold gate when unlocked', () => {
    const insideDoor = clampToPlayableBounds(0.5, 16.2, false);
    expect(insideDoor).toEqual({ x: 0.5, z: 16.2 });
  });
});

describe('isHitByShockwaveRing', () => {
  it('hits grounded target inside the expanding ring band', () => {
    expect(isHitByShockwaveRing({ x: 0, z: 0 }, { x: 4.0, z: 0 }, 0, 3.2, 4.6)).toBe(true);
  });

  it('misses jumping target above jumpClearHeight right over the ring', () => {
    expect(isHitByShockwaveRing({ x: 0, z: 0 }, { x: 4.0, z: 0 }, 0.65, 3.2, 4.6)).toBe(false);
  });

  it('misses grounded target inside the ring hole or past outer edge', () => {
    expect(isHitByShockwaveRing({ x: 0, z: 0 }, { x: 2.1, z: 0 }, 0, 3.2, 4.6)).toBe(false);
    expect(isHitByShockwaveRing({ x: 0, z: 0 }, { x: 5.5, z: 0 }, 0, 3.2, 4.6)).toBe(false);
  });
});

describe('separateCircles', () => {
  it('leaves non-overlapping circles untouched', () => {
    const res = separateCircles({ x: 0, z: 3 }, 0.58, { x: 0, z: 0 }, 1.28);
    expect(res.separated).toBe(false);
    expect(res.a).toEqual({ x: 0, z: 3 });
    expect(res.b).toEqual({ x: 0, z: 0 });
  });

  it('pushes overlapping circles apart according to weightA', () => {
    const res = separateCircles({ x: 1, z: 0 }, 0.6, { x: 0, z: 0 }, 1.4, 0.8);
    expect(res.separated).toBe(true);
    expect(res.a.x).toBeCloseTo(1.8);
    expect(res.b.x).toBeCloseTo(-0.2);
  });

  it('handles exact zero-distance overlap safely along +Z', () => {
    const res = separateCircles({ x: 2, z: 3 }, 0.5, { x: 2, z: 3 }, 1.5, 0.85);
    expect(res.separated).toBe(true);
    expect(res.a.z).toBeCloseTo(3 + 2.0 * 0.85);
    expect(res.b.z).toBeCloseTo(3 - 2.0 * 0.15);
  });
});

describe('computeBossJumpArc', () => {
  it('returns exact ground endpoints at <= 0 and >= 1', () => {
    expect(computeBossJumpArc(-0.2, 4.4)).toEqual({ y: 0, horizProgress: 0 });
    expect(computeBossJumpArc(0, 4.4)).toEqual({ y: 0, horizProgress: 0 });
    expect(computeBossJumpArc(1, 4.4)).toEqual({ y: 0, horizProgress: 1 });
    expect(computeBossJumpArc(1.3, 4.4)).toEqual({ y: 0, horizProgress: 1 });
  });

  it('reaches exact peakHeight at the 0.62 apex', () => {
    const apex = computeBossJumpArc(0.62, 4.5);
    expect(apex.y).toBeCloseTo(4.5, 6);
  });

  it('plunges faster per unit progress during descent than ascent', () => {
    const peak = 4.4;
    const ascentAvgRate = peak / 0.62;
    const descentAvgRate = peak / 0.38;
    expect(descentAvgRate).toBeGreaterThan(ascentAvgRate);

    const earlyAscent = computeBossJumpArc(0.2, peak);
    const latePlungeStart = computeBossJumpArc(0.8, peak);
    // Over an equal 0.20 progress span, the final plunge (0.8 -> 1.0) drops further than initial ascent (0.0 -> 0.2) rises
    expect(latePlungeStart.y).toBeGreaterThan(earlyAscent.y);
  });

  it('produces strictly increasing horizProgress within [0, 1]', () => {
    let prev = -1;
    for (let i = 0; i <= 20; i++) {
      const p = i / 20;
      const { horizProgress } = computeBossJumpArc(p, 4.0);
      expect(horizProgress).toBeGreaterThanOrEqual(0);
      expect(horizProgress).toBeLessThanOrEqual(1);
      expect(horizProgress).toBeGreaterThan(prev);
      prev = horizProgress;
    }
  });
});

describe('isBossBowedInSlamRecovery', () => {
  it('returns true inside slam recovery windows and false outside', () => {
    expect(isBossBowedInSlamRecovery('attack_colossal_drop', 1.4)).toBe(false);
    expect(isBossBowedInSlamRecovery('attack_colossal_drop', 1.9)).toBe(true);
    expect(isBossBowedInSlamRecovery('attack_colossal_drop', 2.8)).toBe(false);

    expect(isBossBowedInSlamRecovery('attack_jump_slam', 1.1)).toBe(false);
    expect(isBossBowedInSlamRecovery('attack_jump_slam', 1.6)).toBe(true);
    expect(isBossBowedInSlamRecovery('attack_jump_slam', 2.2)).toBe(false);

    expect(isBossBowedInSlamRecovery('attack_chain_slam', 1.15)).toBe(true);
    expect(isBossBowedInSlamRecovery('attack_chain_combo', 1.05)).toBe(true);
    expect(isBossBowedInSlamRecovery('idle', 1.5)).toBe(false);
  });
});

describe('evaluateMareHeadKick', () => {
  it('does not tear a head when boss is neutral with low posture', () => {
    expect(
      evaluateMareHeadKick({
        bossState: 'idle',
        bossStateElapsed: 0.5,
        bossPosture: 20,
        bossMaxPosture: 100,
        kickPostureDamage: 65,
        severedHeadCount: 0,
        calledDuringOpening: false,
      }),
    ).toEqual({
      tearsHead: false,
      reason: 'none',
      breaksPosture: false,
    });
  });

  it('tears a head when boss is staggered', () => {
    expect(
      evaluateMareHeadKick({
        bossState: 'staggered',
        bossStateElapsed: 1.0,
        bossPosture: 0,
        bossMaxPosture: 100,
        kickPostureDamage: 65,
        severedHeadCount: 0,
        calledDuringOpening: false,
      }),
    ).toEqual({
      tearsHead: true,
      reason: 'staggered',
      breaksPosture: false,
    });
  });

  it('tears a head during slam recovery or when called during an opening', () => {
    expect(
      evaluateMareHeadKick({
        bossState: 'attack_colossal_drop',
        bossStateElapsed: 1.9,
        bossPosture: 10,
        bossMaxPosture: 100,
        kickPostureDamage: 65,
        severedHeadCount: 0,
        calledDuringOpening: false,
      }),
    ).toEqual({
      tearsHead: true,
      reason: 'slam_recovery',
      breaksPosture: false,
    });

    expect(
      evaluateMareHeadKick({
        bossState: 'idle',
        bossStateElapsed: 0.2,
        bossPosture: 10,
        bossMaxPosture: 100,
        kickPostureDamage: 65,
        severedHeadCount: 1,
        calledDuringOpening: true,
      }),
    ).toEqual({
      tearsHead: true,
      reason: 'slam_recovery',
      breaksPosture: false,
    });
  });

  it('tears a head when kick breaks boss posture', () => {
    expect(
      evaluateMareHeadKick({
        bossState: 'walk',
        bossStateElapsed: 0.4,
        bossPosture: 40,
        bossMaxPosture: 100,
        kickPostureDamage: 65,
        severedHeadCount: 0,
        calledDuringOpening: false,
      }),
    ).toEqual({
      tearsHead: true,
      reason: 'posture_break',
      breaksPosture: true,
    });
  });

  it('caps non-lethal severed heads at 2 and allows the 3rd on lethal kicks', () => {
    expect(
      evaluateMareHeadKick({
        bossState: 'staggered',
        bossStateElapsed: 0.8,
        bossPosture: 0,
        bossMaxPosture: 60,
        kickPostureDamage: 65,
        severedHeadCount: 2,
        calledDuringOpening: true,
        isLethal: false,
      }),
    ).toEqual({
      tearsHead: false,
      reason: 'none',
      breaksPosture: false,
    });

    expect(
      evaluateMareHeadKick({
        bossState: 'staggered',
        bossStateElapsed: 0.8,
        bossPosture: 0,
        bossMaxPosture: 60,
        kickPostureDamage: 65,
        severedHeadCount: 2,
        calledDuringOpening: true,
        isLethal: true,
      }),
    ).toEqual({
      tearsHead: true,
      reason: 'staggered',
      breaksPosture: false,
    });
  });
});

describe('classifyHitFeedback', () => {
  it('returns sparks for low-damage non-heavy hits', () => {
    expect(classifyHitFeedback(68, false, false)).toBe('sparks');
    expect(classifyHitFeedback(74, false, false)).toBe('sparks');
  });

  it('returns blood_spray for follow-up, heavy, or high-damage hits', () => {
    expect(classifyHitFeedback(60, true, false)).toBe('blood_spray');
    expect(classifyHitFeedback(76, false, false)).toBe('blood_spray');
    expect(classifyHitFeedback(92, false, false)).toBe('blood_spray');
    expect(classifyHitFeedback(102, true, false)).toBe('blood_spray');
  });

  it('returns crit_blood_spray whenever crit is true', () => {
    expect(classifyHitFeedback(68, false, true)).toBe('crit_blood_spray');
    expect(classifyHitFeedback(240, true, true)).toBe('crit_blood_spray');
  });
});
