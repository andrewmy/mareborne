import type { Messages } from './index.ts';

export const lv: Messages = {
  pageTitle: 'ĶĒVES DĒLS — Folkloras kaujas prototips',
  bootTitle: 'ĶĒVES DĒLS',
  bootSub: 'Tuvojoties sētai…',
  bootAriaLabel: 'Ielādē ĶĒVES DĒLS',
  webglUnavailableKicker: 'Grafika nav pieejama',
  webglUnavailableTitle: 'Nepieciešams WebGL',
  webglUnavailableDesc:
    'ĶĒVES DĒLS prasa WebGL aparatūras grafiku 3D sētas arēnas attēlošanai. Ieslēdz aparatūras paātrinājumu pārlūka iestatījumos vai izmēģini modernu pārlūku.',
  webglLostKicker: 'Grafikas konteksts apturēts',
  webglLostTitle: '3D konteksts zudis',
  webglLostDesc:
    'Pārlūkprogramma apturēja WebGL grafiku (bieži pēc lietotņu pārslēgšanas vai mazas GPU atmiņas). Uzgaidi brīdi automātiskai atjaunošanai vai pārlādē lapu.',
  webglReload: 'Pārlādēt lapu',

  heroName: 'KURBADS',
  bossName: 'TRĪSGALVIS',
  watermarkTitle: 'ĶĒVES DĒLS',
  languageSelectorLabel: 'Valoda',
  languageShortName: 'LV · Latviešu',

  titleEyebrow: 'LATVIEŠU FOLKLORAS KAUJAS PROTOTIPS',
  titleMain: 'ĶĒVES DĒLS',
  titleSub: 'KURBADS · SĒTA',
  titleLeadHtml:
    'Divas ceļmalas svētnīcas gaida miglainajā ceļā pirms vārtiem. Viena nes mātes zīmi, otra ir raganas māns. Vēro uzmanīgi, pirms pieņem — vai cērt. Aiz koka vārtiem gaida <strong>Trīsgalvis</strong>.',
  titleGamepadHeading: 'DualSense / Pults',
  titleKbmHeading: 'Klaviatūra un pele',
  titleGamepadControls: [
    { keys: 'L-svira / R-svira', action: 'Kustība un kamera' },
    { keys: 'R1 / R2', action: 'Viegls sitiens / Smags cirtiens' },
    { keys: 'L1', action: 'Bloks (īsi = Dzelzs atsišana)' },
    { keys: '○ (īsi / turēt) / ✕', action: 'Vēliens / Skrējiens / Lēciens' },
    { keys: '□ / △ / L2', action: 'Zāles / Svētnīca / Mātes sauciens' },
    { keys: 'R3 / Options', action: 'Mērķēšana / Vadība' },
  ],
  titleKbmControls: [
    { keys: 'WASD / Pele', action: 'Kustība un kamera' },
    { keys: 'LMB / C (Shift+LMB)', action: 'Viegls / Smags sitiens' },
    { keys: 'RMB', action: 'Bloks (īsi = Dzelzs atsišana)' },
    { keys: 'Space / Shift / F', action: 'Vēliens / Skrējiens / Lēciens' },
    { keys: 'R / E / X', action: 'Zāles / Svētnīca / Mātes sauciens' },
    { keys: 'Q (vai MMB) / `', action: 'Mērķēšana / Regulētājs' },
  ],
  startBtn: 'IEIET SĒTĀ (✕ / Enter)',

  pauseHeading: 'PAUZE · VADĪBA',
  pauseGamepadHeading: 'DualSense',
  pauseKbmHeading: 'Klaviatūra un pele',
  pauseGamepadControls: [
    { keys: 'R1 / R2', action: 'Viegla / Smaga vāle' },
    { keys: 'L1', action: 'Bloks un laicīga atsišana' },
    { keys: '○ (īsi / turēt) / ✕', action: 'Vēliens / Skrējiens / Lēciens' },
    { keys: '□ / △ / L2', action: 'Zāles / Svētnīca / Mātes sauciens' },
    { keys: 'R3 / Options', action: 'Mērķēšana / Turpināt' },
  ],
  pauseKbmControls: [
    { keys: 'LMB / C (Shift+LMB)', action: 'Viegla / Smaga vāle' },
    { keys: 'RMB', action: 'Bloks un laicīga atsišana' },
    { keys: 'Space / Shift / F', action: 'Vēliens / Skrējiens / Lēciens' },
    { keys: 'R / E / X', action: 'Zāles / Svētnīca / Mātes sauciens' },
    { keys: 'Q vai MMB / `', action: 'Mērķēšana / Regulētājs' },
  ],
  resumeBtn: 'Turpināt',
  muteAudio: 'Izslēgt skaņu',
  unmuteAudio: 'Ieslēgt skaņu',
  resetRunBtn: 'Sākt no jauna',

  skyDay: 'Drūma diena',
  skyNight: 'Mēness nakts',
  skyBtnDay: 'Debesis: Drūma diena',
  skyBtnNight: 'Debesis: Mēness nakts',
  toastAtmosphereDay: 'ATMOSFĒRA · Drūma negaisa diena',
  toastAtmosphereNight: 'ATMOSFĒRA · Mēness nakts',

  endDeadTitle: 'TU KRITI',
  endDeadSub: 'SĒTA PALIEK TUMSĀ',
  endDeadBtn: 'CELTIES VĒLREIZ (✕ / Enter)',
  endVictoryTitle: 'TRĪSGALVIS KRITIS',
  endVictorySub: 'SĒTA ATBRĪVOTA',
  endVictoryBtn: 'CĪNĪTIES VĒLREIZ (✕ / Enter)',

  flaskBadge: (flasks, maxFlasks) => `Zāles · ${flasks}/${maxFlasks}`,
  mareReady: (btn) => `Māte · Gatava (${btn})`,
  mareOffended: 'Māte · Aizvainota',
  mareEmpty: 'Māte · —',
  statusDiscernment: 'Atjautība +15% Stāja',
  statusWitchChill: (seconds) => `Raganas sals ${seconds}s`,
  bossDefaultSub: 'Trīs galvu milzis',
  bossPhase2Sub: 'II fāze · Saniknots',
  bossStaggeredSub: 'SATRICINĀTS — SIT TAGAD!',
  bossHeadsLeftSub: (headsLeft, phase2) => {
    const heads =
      headsLeft === 1
        ? '1 galva atlikusi'
        : headsLeft === 0
          ? '0 galvu atlicis'
          : `${headsLeft} galvas atlikušas`;
    return phase2 ? `II fāze · ${heads} · Novājināts` : `${heads} · Novājināts`;
  },

  shrinePrompt: (btn) => `[${btn}] Pieņemt svētnīcu · vai Cērt, lai atmaskotu`,
  critPrompt: (btn) => `[${btn}] KRITISKS TRIECIENS`,
  stripDualSensePill: 'DualSense',
  stripDualSenseText:
    'R1 Viegls · R2 Smags · L1 Atsist · ○ Vēliens/Skrējiens · ✕ Lēkt · □ Zāles · △ Svētnīca · L2 Māte · R3 Mērķis',
  stripXboxPill: 'Xbox pults',
  stripXboxText:
    'RB Viegls · RT Smags · LB Atsist · B Vēliens/Skrējiens · A Lēkt · X Zāles · Y Svētnīca · LT Māte · R3 Mērķis',
  stripKbmPill: 'Klav. + pele',
  stripKbmPadReadyPill: 'Klav. + pele (Pults gatava)',
  stripKbmText:
    'LMB Viegls · C Smags · RMB Atsist · Space Vēliens · F Lēkt · Shift Skriet · R Zāles · E Svētnīca · X Māte · Q Mērķis · ` Regulētājs',

  tunerTitle: 'SAJŪTU REGULĒTĀJS (`)',
  tunerReset: 'Atiestatīt',
  tunerRollOnPress: 'Pults vēliens nospiežot',
  tunerAtmosphere: 'Atmosfēra',
  tunerLanguage: 'Valoda',
  tunerFields: {
    hitstopLightMs: 'Viegls aizturs (ms)',
    hitstopHeavyMs: 'Smags aizturs (ms)',
    rollIFramesEnd: 'Neievainojamība (s)',
    rollDistance: 'Vēliena garums (m)',
    deflectWindow: 'Atsišanas logs (s)',
    staminaRegenPerSec: 'Izturības atjaunoš. /s',
    cameraDistance: 'Kameras attālums',
    playerDamageScale: 'Spēlētāja spēks x',
    bossSpeedScale: 'Bosa ātrums x',
    bossDamageScale: 'Bosa spēks x',
  },

  toastApproachShrines:
    'Divas ceļmalas svētnīcas gaida pirms sētas. Vēro uzmanīgi, pirms uzticies kādai no tām.',
  toastGuardBroken: 'AIZSARDZĪBA SALAUZTA!',
  toastPoiseBroken: 'LĪDZSVARS ZAUDĒTS!',
  toastBossPhase2: 'TRĪSGALVIS SANIKNOTS — II FĀZE',
  toastPostureBroken: 'STĀJA SALAUZTA — IEKĀP ZELTA ZĪMĒ!',
  toastMareBlessed: 'MĀTES SVĒTĪBA · Pieņemta (Cīņā spied L2 / X)',
  toastWitchTrap: 'RAGANAS MĀNS! Pārģērbtā svētnīca kož — izturība sastingst!',
  toastBossWake: 'TRĪSGALVIS · Trīs galvu milzis',
  toastWitchExposed: (mareStillIntact) =>
    mareStillIntact
      ? 'ATJAUTĪBA! Viltus svētnīca sašķīst asins šļakatās (+15% stājas trieciens). Pieņem īsto svētnīcu!'
      : 'ATJAUTĪBA! Viltus svētnīca sašķīst asins šļakatās (+15% stājas trieciens).',
  toastMareDesecrated: 'Tu iesiti mātes zīmei! Abas svētnīcas aizveras klusumā.',
  toastHeadSevered: 'GALVA NORAUTA! Māte piededzina norauto kaklu — Trīsgalvis novājināts!',
  toastMareKick: 'MĀTES SPĒRIENS! Sauc, kad milzis satricināts vai noliecies, lai norautu galvu.',
  toastScreenshotSaved: (filename, copiedToClipboard) =>
    copiedToClipboard
      ? `Ekrānuzņēmums saglabāts un nokopēts: ${filename}`
      : `Ekrānuzņēmums saglabāts: ${filename}`,

  buildTooltip: (stamp) => `Būvējums ${stamp}`,
  buildReloadLabel: (stamp) => `↻ PĀRLĀDĒT · b${stamp}`,
  buildReloadTooltip: (stamp) => `Jauns būvējums ${stamp} gatavs — spied, lai pārlādētu`,
};
