export interface CombatTuning {
  hitstopLightMs: number;
  hitstopHeavyMs: number;
  hitstopDeflectMs: number;
  rollDuration: number;
  rollIFramesStart: number;
  rollIFramesEnd: number;
  rollDistance: number;
  rollStamina: number;
  inputBufferWindow: number;
  deflectWindow: number;
  staminaMax: number;
  staminaRegenPerSec: number;
  staminaRegenDelay: number;
  cameraDistance: number;
  cameraHeight: number;
  cameraFov: number;
  playerDamageScale: number;
  bossSpeedScale: number;
  bossDamageScale: number;
  rollOnPressGamepad: boolean;
}

export const DEFAULT_TUNING: CombatTuning = {
  hitstopLightMs: 64,
  hitstopHeavyMs: 110,
  hitstopDeflectMs: 68,
  rollDuration: 0.44,
  rollIFramesStart: 0,
  rollIFramesEnd: 0.34,
  rollDistance: 4.8,
  rollStamina: 20,
  inputBufferWindow: 0.28,
  deflectWindow: 0.2,
  staminaMax: 100,
  staminaRegenPerSec: 38,
  staminaRegenDelay: 0.45,
  cameraDistance: 5.2,
  cameraHeight: 2.3,
  cameraFov: 54,
  playerDamageScale: 1.0,
  bossSpeedScale: 1.0,
  bossDamageScale: 1.0,
  rollOnPressGamepad: true,
};

export function createTuning(overrides?: Partial<CombatTuning>): CombatTuning {
  return { ...DEFAULT_TUNING, ...overrides };
}
