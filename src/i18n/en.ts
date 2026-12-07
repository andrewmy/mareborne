import type { Messages } from './index.ts';

export const en: Messages = {
  pageTitle: 'MAREBORNE — Folklore Combat Prototype',
  bootTitle: 'MAREBORNE',
  bootSub: 'Approaching the Homestead…',
  bootAriaLabel: 'Loading MAREBORNE',
  webglUnavailableKicker: 'Graphics Unavailable',
  webglUnavailableTitle: 'WebGL Required',
  webglUnavailableDesc:
    'MAREBORNE needs WebGL hardware graphics to render the 3D homestead arena. Enable hardware acceleration in your browser settings or try a modern browser.',
  webglLostKicker: 'Graphics Context Paused',
  webglLostTitle: '3D Context Lost',
  webglLostDesc:
    'Your browser paused WebGL graphics (often after switching apps or low GPU memory). Wait a moment for automatic recovery or reload the page.',
  webglReload: 'Reload Page',

  heroName: 'KURBADS',
  bossName: 'TRĪSGALVIS',
  watermarkTitle: 'MAREBORNE',
  languageSelectorLabel: 'Language',
  languageShortName: 'EN · English',

  titleEyebrow: 'LATVIAN FOLKLORE COMBAT PROTOTYPE',
  titleMain: 'MAREBORNE',
  titleSub: 'THE HOMESTEAD',
  titleLeadHtml:
    'Two wayside shrines wait along the misted path before the gate. One bears your mother’s mark; one is a witch’s lie. Observe closely before you claim — or strike. Beyond the timber gate waits <strong>Trīsgalvis</strong>.',
  titleGamepadHeading: 'DualSense / Controller',
  titleKbmHeading: 'Keyboard & Mouse',
  titleGamepadControls: [
    { keys: 'L-Stick / R-Stick', action: 'Move & Camera' },
    { keys: 'R1 / R2', action: 'Light Combo / Heavy Crush' },
    { keys: 'L1', action: 'Guard (Tap = Iron Deflect)' },
    { keys: 'Circle (tap / hold) / Cross', action: 'Roll / Sprint / Jump' },
    { keys: 'Square / Triangle / L2', action: 'Heal / Inspect / Mare’s Call' },
    { keys: 'R3 / Options', action: 'Lock-On / Controls' },
  ],
  titleKbmControls: [
    { keys: 'WASD / Mouse', action: 'Move & Camera' },
    { keys: 'LMB / C (or Shift+LMB)', action: 'Light / Heavy' },
    { keys: 'RMB', action: 'Guard (Tap = Iron Deflect)' },
    { keys: 'Space / Shift / F', action: 'Dodge Roll / Sprint / Jump' },
    { keys: 'R / E / X', action: 'Heal / Inspect / Mare’s Call' },
    { keys: 'Q (or MMB) / `', action: 'Lock-On / Feel Tuner' },
  ],
  startBtn: 'ENTER THE HOMESTEAD (✕ / Enter)',

  pauseHeading: 'PAUSED · CONTROLS',
  pauseGamepadHeading: 'DualSense',
  pauseKbmHeading: 'Keyboard & Mouse',
  pauseGamepadControls: [
    { keys: 'R1 / R2', action: 'Light / Heavy Club' },
    { keys: 'L1', action: 'Guard & Timed Deflect' },
    { keys: '○ Tap / Hold / ✕', action: 'Roll / Sprint / Jump' },
    { keys: '□ / △ / L2', action: 'Heal / Shrine / Mare’s Call' },
    { keys: 'R3 / Options', action: 'Lock-On / Resume' },
  ],
  pauseKbmControls: [
    { keys: 'LMB / C (Shift+LMB)', action: 'Light / Heavy Club' },
    { keys: 'RMB', action: 'Guard & Timed Deflect' },
    { keys: 'Space / Shift / F', action: 'Dodge Roll / Sprint / Jump' },
    { keys: 'R / E / X', action: 'Heal / Shrine / Mare’s Call' },
    { keys: 'Q or MMB / `', action: 'Lock-On / Feel Tuner' },
  ],
  resumeBtn: 'Resume',
  muteAudio: 'Mute Audio',
  unmuteAudio: 'Unmute Audio',
  resetRunBtn: 'Reset Run',

  skyDay: 'Ominous Day',
  skyNight: 'Moonlit Night',
  skyBtnDay: 'Sky: Ominous Day',
  skyBtnNight: 'Sky: Moonlit Night',
  toastAtmosphereDay: 'ATMOSPHERE · Ominous Storm Day',
  toastAtmosphereNight: 'ATMOSPHERE · Moonlit Night',

  endDeadTitle: 'YOU DIED',
  endDeadSub: 'THE HOMESTEAD REMAINS IN DARKNESS',
  endDeadBtn: 'RISE AGAIN (✕ / Enter)',
  endVictoryTitle: 'TRĪSGALVIS FELLED',
  endVictorySub: 'THE HOMESTEAD IS FREED',
  endVictoryBtn: 'REMATCH (✕ / Enter)',

  flaskBadge: (flasks, maxFlasks) => `Herbs · ${flasks}/${maxFlasks}`,
  mareReady: (btn) => `Mare · Ready (${btn})`,
  mareOffended: 'Mare · Offended',
  mareEmpty: 'Mare · —',
  statusDiscernment: 'Discernment +15% Posture',
  statusWitchChill: (seconds) => `Witch’s Chill ${seconds}s`,
  bossDefaultSub: 'Three-Headed Giant',
  bossPhase2Sub: 'Phase II · Enraged',
  bossStaggeredSub: 'STAGGERED — PUNISH NOW!',
  bossHeadsLeftSub: (headsLeft, phase2) =>
    phase2
      ? `Phase II · ${headsLeft} ${headsLeft === 1 ? 'Head' : 'Heads'} Left · Weakened`
      : `${headsLeft} ${headsLeft === 1 ? 'Head' : 'Heads'} Left · Weakened`,

  shrinePrompt: (btn) => `[${btn}] Claim Wayside Shrine · or Strike to Expose`,
  critPrompt: (btn) => `[${btn}] CRITICAL STRIKE`,
  stripDualSensePill: 'DualSense',
  stripDualSenseText:
    'R1 Light · R2 Heavy · L1 Deflect · ○ Roll/Sprint · ✕ Jump · □ Heal · △ Shrine · L2 Mare · R3 Lock',
  stripXboxPill: 'Xbox Pad',
  stripXboxText:
    'RB Light · RT Heavy · LB Deflect · B Roll/Sprint · A Jump · X Heal · Y Shrine · LT Mare · R3 Lock',
  stripKbmPill: 'KBM',
  stripKbmPadReadyPill: 'KBM (Pad Ready)',
  stripKbmText:
    'LMB Light · C Heavy · RMB Deflect · Space Roll · F Jump · Shift Sprint · R Heal · E Shrine · X Mare · Q Lock · ` Tuner',

  tunerTitle: 'LIVE FEEL TUNER (`)',
  tunerReset: 'Reset Defaults',
  tunerRollOnPress: 'Gamepad Roll on Press',
  tunerAtmosphere: 'Atmosphere',
  tunerLanguage: 'Language',
  tunerFields: {
    hitstopLightMs: 'Hitstop Light (ms)',
    hitstopHeavyMs: 'Hitstop Heavy (ms)',
    rollIFramesEnd: 'Roll i-frames End (s)',
    rollDistance: 'Roll Distance (m)',
    deflectWindow: 'Deflect Window (s)',
    staminaRegenPerSec: 'Stamina Regen /s',
    cameraDistance: 'Camera Distance',
    playerDamageScale: 'Player Damage x',
    bossSpeedScale: 'Boss Speed x',
    bossDamageScale: 'Boss Damage x',
  },

  toastApproachShrines:
    'Two wayside shrines wait before the homestead. Observe closely before trusting either.',
  toastGuardBroken: 'GUARD BROKEN!',
  toastPoiseBroken: 'POISE BROKEN!',
  toastBossPhase2: 'TRĪSGALVIS ENRAGED — PHASE II',
  toastPostureBroken: 'POSTURE BROKEN — STEP INTO THE GOLDEN SEAL!',
  toastMareBlessed: 'MARE’S BLESSING · Claimed (Press L2 / X in battle)',
  toastWitchTrap: 'WITCH’S TRICK! The disguised shrine bites — stamina chilled!',
  toastBossWake: 'TRĪSGALVIS · Three-Headed Giant',
  toastWitchExposed: (mareStillIntact) =>
    mareStillIntact
      ? 'DISCERNMENT! The false shrine shatters in a spray of blood (+15% Posture Break). Claim the true shrine!'
      : 'DISCERNMENT! The false shrine shatters in a spray of blood (+15% Posture Break).',
  toastMareDesecrated: 'You struck your mother’s sign! Both shrines seal in silence.',
  toastHeadSevered: 'HEAD SEVERED! Mother Mare sears the severed neck — Trīsgalvis weakened!',
  toastMareKick: 'MARE’S KICK! Call while staggered or bowed to tear off a head.',
  toastScreenshotSaved: (filename, copiedToClipboard) =>
    copiedToClipboard ? `Screenshot saved & copied: ${filename}` : `Screenshot saved: ${filename}`,

  buildTooltip: (stamp) => `Build ${stamp}`,
  buildReloadLabel: (stamp) => `↻ RELOAD · b${stamp}`,
  buildReloadTooltip: (stamp) => `New build ${stamp} ready — click to reload`,
};
