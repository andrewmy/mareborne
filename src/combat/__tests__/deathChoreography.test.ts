import { describe, expect, it } from 'vitest';
import {
  computeDissolveProgress,
  getKurbadsDeathTiming,
  getTrisgalvisDeathTiming,
  selectKurbadsDeathVariant,
  selectTrisgalvisDeathVariant,
  type KurbadsDeathVariant,
  type TrisgalvisDeathVariant,
} from '../deathChoreography.ts';

describe('selectKurbadsDeathVariant', () => {
  it('picks slam_launch when airborne or hit by slam', () => {
    expect(
      selectKurbadsDeathVariant({ isSlam: true, wasAirborne: false, guardBroken: false }),
    ).toBe('slam_launch');
    expect(selectKurbadsDeathVariant({ isSlam: false, wasAirborne: true, guardBroken: true })).toBe(
      'slam_launch',
    );
  });

  it('picks guard_shatter when guard was broken without slam/airborne', () => {
    expect(
      selectKurbadsDeathVariant({ isSlam: false, wasAirborne: false, guardBroken: true }),
    ).toBe('guard_shatter');
  });

  it('defaults to kneel_collapse for standard lethal hits', () => {
    expect(
      selectKurbadsDeathVariant({ isSlam: false, wasAirborne: false, guardBroken: false }),
    ).toBe('kneel_collapse');
  });
});

describe('selectTrisgalvisDeathVariant', () => {
  it('picks crit_execution when staggered or finished by critical hit', () => {
    expect(
      selectTrisgalvisDeathVariant({ wasStaggered: false, fromCritical: true, heavyBlow: false }),
    ).toBe('crit_execution');
    expect(
      selectTrisgalvisDeathVariant({ wasStaggered: true, fromCritical: false, heavyBlow: true }),
    ).toBe('crit_execution');
  });

  it('picks heavy_topple on heavy blows when not staggered', () => {
    expect(
      selectTrisgalvisDeathVariant({ wasStaggered: false, fromCritical: false, heavyBlow: true }),
    ).toBe('heavy_topple');
  });

  it('defaults to kneel_collapse on standard lethal hits', () => {
    expect(
      selectTrisgalvisDeathVariant({ wasStaggered: false, fromCritical: false, heavyBlow: false }),
    ).toBe('kneel_collapse');
  });
});

describe('death timings', () => {
  it('enforces valid ordered beats for all Kurbads variants', () => {
    const variants: KurbadsDeathVariant[] = ['kneel_collapse', 'slam_launch', 'guard_shatter'];
    for (const v of variants) {
      const t = getKurbadsDeathTiming(v);
      expect(t.beat1Time).toBeGreaterThan(0);
      expect(t.beat2Time).toBeGreaterThan(t.beat1Time);
      expect(t.collapseDuration).toBeGreaterThan(t.beat2Time);
      expect(t.dissolveDuration).toBeGreaterThan(0);
    }
  });

  it('enforces valid ordered beats for all Trisgalvis variants', () => {
    const variants: TrisgalvisDeathVariant[] = ['kneel_collapse', 'crit_execution', 'heavy_topple'];
    for (const v of variants) {
      const t = getTrisgalvisDeathTiming(v);
      expect(t.beat1Time).toBeGreaterThan(0);
      expect(t.beat2Time).toBeGreaterThan(t.beat1Time);
      expect(t.collapseDuration).toBeGreaterThan(t.beat2Time);
      expect(t.dissolveDuration).toBeGreaterThan(0);
    }
  });
});

describe('computeDissolveProgress', () => {
  it('returns 0 before dissolveStart, 0.5 at midpoint, and 1 after end', () => {
    expect(computeDissolveProgress(1.0, 2.0, 2.0)).toBe(0);
    expect(computeDissolveProgress(2.0, 2.0, 2.0)).toBe(0);
    expect(computeDissolveProgress(3.0, 2.0, 2.0)).toBeCloseTo(0.5, 5);
    expect(computeDissolveProgress(4.0, 2.0, 2.0)).toBe(1);
    expect(computeDissolveProgress(5.0, 2.0, 2.0)).toBe(1);
  });

  it('is monotonically increasing across the dissolve window', () => {
    let prev = 0;
    for (let t = 2.0; t <= 4.0; t += 0.1) {
      const cur = computeDissolveProgress(t, 2.0, 2.0);
      expect(cur).toBeGreaterThanOrEqual(prev);
      prev = cur;
    }
  });
});
