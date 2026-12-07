import { en } from './en.ts';
import { lv } from './lv.ts';

export type Locale = 'en' | 'lv';

export const SUPPORTED_LOCALES: readonly Locale[] = ['en', 'lv'];
export const LOCALE_STORAGE_KEY = 'mareborne_locale';

export type TunerNumericKey =
  | 'hitstopLightMs'
  | 'hitstopHeavyMs'
  | 'rollIFramesEnd'
  | 'rollDistance'
  | 'deflectWindow'
  | 'staminaRegenPerSec'
  | 'cameraDistance'
  | 'playerDamageScale'
  | 'bossSpeedScale'
  | 'bossDamageScale';

export interface ControlItem {
  keys: string;
  action: string;
}

export interface Messages {
  // Document & boot/fallback
  pageTitle: string;
  bootTitle: string;
  bootSub: string;
  bootAriaLabel: string;
  webglUnavailableKicker: string;
  webglUnavailableTitle: string;
  webglUnavailableDesc: string;
  webglLostKicker: string;
  webglLostTitle: string;
  webglLostDesc: string;
  webglReload: string;

  // Identity & watermark
  heroName: string;
  bossName: string;
  watermarkTitle: string;
  languageSelectorLabel: string;
  languageShortName: string;

  // Title screen
  titleEyebrow: string;
  titleMain: string;
  titleSub: string;
  titleLeadHtml: string;
  titleGamepadHeading: string;
  titleKbmHeading: string;
  titleGamepadControls: readonly ControlItem[];
  titleKbmControls: readonly ControlItem[];
  startBtn: string;

  // Pause screen
  pauseHeading: string;
  pauseGamepadHeading: string;
  pauseKbmHeading: string;
  pauseGamepadControls: readonly ControlItem[];
  pauseKbmControls: readonly ControlItem[];
  resumeBtn: string;
  muteAudio: string;
  unmuteAudio: string;
  resetRunBtn: string;

  // Atmosphere
  skyDay: string;
  skyNight: string;
  skyBtnDay: string;
  skyBtnNight: string;
  toastAtmosphereDay: string;
  toastAtmosphereNight: string;

  // End screens
  endDeadTitle: string;
  endDeadSub: string;
  endDeadBtn: string;
  endVictoryTitle: string;
  endVictorySub: string;
  endVictoryBtn: string;

  // HUD badges & boss bar
  flaskBadge: (flasks: number, maxFlasks: number) => string;
  mareReady: (btn: string) => string;
  mareOffended: string;
  mareEmpty: string;
  statusDiscernment: string;
  statusWitchChill: (seconds: number) => string;
  bossDefaultSub: string;
  bossPhase2Sub: string;
  bossStaggeredSub: string;
  bossHeadsLeftSub: (headsLeft: number, phase2: boolean) => string;

  // Interact prompts & control strip
  shrinePrompt: (btn: string) => string;
  critPrompt: (btn: string) => string;
  stripDualSensePill: string;
  stripDualSenseText: string;
  stripXboxPill: string;
  stripXboxText: string;
  stripKbmPill: string;
  stripKbmPadReadyPill: string;
  stripKbmText: string;

  // Live Feel Tuner
  tunerTitle: string;
  tunerReset: string;
  tunerRollOnPress: string;
  tunerAtmosphere: string;
  tunerLanguage: string;
  tunerFields: Record<TunerNumericKey, string>;

  // Gameplay toasts
  toastApproachShrines: string;
  toastGuardBroken: string;
  toastPoiseBroken: string;
  toastBossPhase2: string;
  toastPostureBroken: string;
  toastMareBlessed: string;
  toastWitchTrap: string;
  toastBossWake: string;
  toastWitchExposed: (mareStillIntact: boolean) => string;
  toastMareDesecrated: string;
  toastHeadSevered: string;
  toastMareKick: string;
  toastScreenshotSaved: (filename: string, copiedToClipboard: boolean) => string;

  // Build badge
  buildTooltip: (stamp: string) => string;
  buildReloadLabel: (stamp: string) => string;
  buildReloadTooltip: (stamp: string) => string;
}

export function normalizeLocaleTag(tag: string | null | undefined): Locale | null {
  if (!tag) return null;
  const trimmed = tag.trim().toLowerCase();
  if (!trimmed) return null;
  const primary = trimmed.split(/[-_]/)[0];
  if (primary === 'lv') return 'lv';
  if (primary === 'en') return 'en';
  return null;
}

export function detectLocale(options?: {
  stored?: string | null;
  languages?: readonly string[];
  language?: string;
}): Locale {
  if (options?.stored === 'en' || options?.stored === 'lv') {
    return options.stored;
  }

  if (options?.languages && options.languages.length > 0) {
    for (const tag of options.languages) {
      const normalized = normalizeLocaleTag(tag);
      if (normalized) return normalized;
    }
  }

  const fallback = normalizeLocaleTag(options?.language);
  if (fallback) return fallback;

  return 'en';
}

export function loadInitialLocale(): Locale {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    stored = null;
  }

  const languages =
    typeof navigator !== 'undefined' && Array.isArray(navigator.languages)
      ? navigator.languages
      : undefined;
  const language = typeof navigator !== 'undefined' ? navigator.language : undefined;

  return detectLocale({ stored, languages, language });
}

export function saveLocale(locale: Locale): void {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage restrictions
  }
}

export function getMessages(locale: Locale): Messages {
  return locale === 'lv' ? lv : en;
}

export { en, lv };
