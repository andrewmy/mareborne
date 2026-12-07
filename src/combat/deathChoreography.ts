export type KurbadsDeathVariant = 'kneel_collapse' | 'slam_launch' | 'guard_shatter';
export type TrisgalvisDeathVariant = 'kneel_collapse' | 'crit_execution' | 'heavy_topple';

export interface DeathTiming {
  collapseDuration: number;
  beat1Time: number;
  beat1Kind: 'knee' | 'collapse';
  beat2Time: number;
  beat2Kind: 'knee' | 'collapse';
  dissolveStart: number;
  dissolveDuration: number;
}

const KURBADS_DEATH_TIMINGS: Record<KurbadsDeathVariant, DeathTiming> = {
  kneel_collapse: {
    collapseDuration: 1.95,
    beat1Time: 0.58,
    beat1Kind: 'knee',
    beat2Time: 1.48,
    beat2Kind: 'collapse',
    dissolveStart: 1.85,
    dissolveDuration: 1.85,
  },
  slam_launch: {
    collapseDuration: 1.85,
    beat1Time: 0.48,
    beat1Kind: 'collapse',
    beat2Time: 1.52,
    beat2Kind: 'knee',
    dissolveStart: 1.8,
    dissolveDuration: 1.8,
  },
  guard_shatter: {
    collapseDuration: 2.05,
    beat1Time: 0.62,
    beat1Kind: 'knee',
    beat2Time: 1.56,
    beat2Kind: 'collapse',
    dissolveStart: 1.95,
    dissolveDuration: 1.85,
  },
};

const TRISGALVIS_DEATH_TIMINGS: Record<TrisgalvisDeathVariant, DeathTiming> = {
  kneel_collapse: {
    collapseDuration: 2.75,
    beat1Time: 1.02,
    beat1Kind: 'knee',
    beat2Time: 2.28,
    beat2Kind: 'collapse',
    dissolveStart: 2.6,
    dissolveDuration: 2.65,
  },
  crit_execution: {
    collapseDuration: 2.35,
    beat1Time: 0.42,
    beat1Kind: 'knee',
    beat2Time: 1.82,
    beat2Kind: 'collapse',
    dissolveStart: 2.25,
    dissolveDuration: 2.55,
  },
  heavy_topple: {
    collapseDuration: 2.55,
    beat1Time: 0.88,
    beat1Kind: 'knee',
    beat2Time: 1.96,
    beat2Kind: 'collapse',
    dissolveStart: 2.45,
    dissolveDuration: 2.65,
  },
};

export function selectKurbadsDeathVariant(ctx: {
  isSlam: boolean;
  wasAirborne: boolean;
  guardBroken: boolean;
}): KurbadsDeathVariant {
  if (ctx.wasAirborne || ctx.isSlam) {
    return 'slam_launch';
  }
  if (ctx.guardBroken) {
    return 'guard_shatter';
  }
  return 'kneel_collapse';
}

export function selectTrisgalvisDeathVariant(ctx: {
  wasStaggered: boolean;
  fromCritical: boolean;
  heavyBlow: boolean;
}): TrisgalvisDeathVariant {
  if (ctx.fromCritical || ctx.wasStaggered) {
    return 'crit_execution';
  }
  if (ctx.heavyBlow) {
    return 'heavy_topple';
  }
  return 'kneel_collapse';
}

export function getKurbadsDeathTiming(variant: KurbadsDeathVariant): DeathTiming {
  return KURBADS_DEATH_TIMINGS[variant];
}

export function getTrisgalvisDeathTiming(variant: TrisgalvisDeathVariant): DeathTiming {
  return TRISGALVIS_DEATH_TIMINGS[variant];
}

export function computeDissolveProgress(
  elapsed: number,
  dissolveStart: number,
  dissolveDuration: number,
): number {
  if (elapsed <= dissolveStart) return 0;
  if (dissolveDuration <= 0 || elapsed >= dissolveStart + dissolveDuration) return 1;
  const t = (elapsed - dissolveStart) / dissolveDuration;
  return t * t * (3 - 2 * t);
}
