import type { CombatTuning } from '../combat/tuning.ts';
import { getMessages, type ControlItem, type Locale, type TunerNumericKey } from '../i18n/index.ts';
import type { GamepadLayout, InputDevice } from '../input/inputManager.ts';
import type { AtmosphereMode } from '../world/arena.ts';

export interface HudSnapshot {
  screen: 'title' | 'playing' | 'paused' | 'dead' | 'victory';
  endScreenElapsed: number;
  hp: number;
  maxHp: number;
  stamina: number;
  staminaMax: number;
  flasks: number;
  maxFlasks: number;
  mareCharges: number;
  discernmentActive: boolean;
  witchChillTimer: number;
  desecratedRun: boolean;
  bossActive: boolean;
  bossHp: number;
  bossMaxHp: number;
  bossPosture: number;
  bossMaxPosture: number;
  bossPhase2: boolean;
  bossStaggered: boolean;
  bossSeveredHeads: number;
  lockedOn: boolean;
  reticlePos: { x: number; y: number; visible: boolean };
  shrinePrompt: string | null;
  critPrompt: string | null;
  activeDevice: InputDevice;
  gamepadConnected: boolean;
  gamepadLayout: GamepadLayout;
  atmosphere: AtmosphereMode;
  muted: boolean;
  tunerOpen: boolean;
  locale: Locale;
}

const TUNER_NUMERIC_FIELDS: readonly {
  key: TunerNumericKey;
  min: number;
  max: number;
  step: number;
}[] = [
  { key: 'hitstopLightMs', min: 0, max: 140, step: 4 },
  { key: 'hitstopHeavyMs', min: 0, max: 180, step: 4 },
  { key: 'rollIFramesEnd', min: 0.15, max: 0.5, step: 0.02 },
  { key: 'rollDistance', min: 2.5, max: 6.5, step: 0.1 },
  { key: 'deflectWindow', min: 0.08, max: 0.35, step: 0.01 },
  { key: 'staminaRegenPerSec', min: 15, max: 60, step: 1 },
  { key: 'cameraDistance', min: 3.4, max: 7.2, step: 0.1 },
  { key: 'playerDamageScale', min: 0.5, max: 2.0, step: 0.1 },
  { key: 'bossSpeedScale', min: 0.6, max: 1.4, step: 0.05 },
  { key: 'bossDamageScale', min: 0.4, max: 1.8, step: 0.1 },
];

function renderControlList(items: readonly ControlItem[]): string {
  return items.map((item) => `<li><span>${item.keys}</span> ${item.action}</li>`).join('');
}

function renderControlsColumns(
  gamepadHeading: string,
  gamepadItems: readonly ControlItem[],
  kbmHeading: string,
  kbmItems: readonly ControlItem[],
): string {
  return `
    <div>
      <h3>${gamepadHeading}</h3>
      <ul>${renderControlList(gamepadItems)}</ul>
    </div>
    <div>
      <h3>${kbmHeading}</h3>
      <ul>${renderControlList(kbmItems)}</ul>
    </div>
  `;
}

function renderLangSwitch(ariaLabel: string): string {
  return `
    <div class="lang-switch" role="group" aria-label="${ariaLabel}">
      <button type="button" class="lang-btn" data-locale="en" aria-pressed="false">EN</button>
      <button type="button" class="lang-btn" data-locale="lv" aria-pressed="false">LV</button>
    </div>
  `;
}

export class HudOverlay {
  private readonly root: HTMLElement;
  private readonly titleScreen: HTMLElement;
  private readonly pauseScreen: HTMLElement;
  private readonly endScreen: HTMLElement;
  private readonly endTitle: HTMLElement;
  private readonly endSubtitle: HTMLElement;
  private readonly endActions: HTMLElement;
  private readonly endBtn: HTMLElement;
  private readonly playerBars: HTMLElement;
  private readonly hpFill: HTMLElement;
  private readonly hpTrail: HTMLElement;
  private readonly stamFill: HTMLElement;
  private readonly flaskBadge: HTMLElement;
  private readonly mareBadge: HTMLElement;
  private readonly statusBadges: HTMLElement;
  private readonly bossBarWrap: HTMLElement;
  private readonly bossHpFill: HTMLElement;
  private readonly bossHpTrail: HTMLElement;
  private readonly bossDmgTally: HTMLElement;
  private readonly bossPostureFill: HTMLElement;
  private readonly bossSubtitle: HTMLElement;
  private readonly reticle: HTMLElement;
  private readonly interactPrompt: HTMLElement;
  private readonly toastBox: HTMLElement;
  private readonly controlStrip: HTMLElement;
  private readonly tunerDrawer: HTMLElement;

  private currentLocale: Locale;
  private toastTimer = 0;
  private hpTrailPct = 100;
  private hpTrailHold = 0;
  private bossTrailPct = 100;
  private bossTrailHold = 0;
  private comboDamage = 0;
  private comboTimer = 0;
  private comboPopTimer = 0;

  constructor(
    container: HTMLElement,
    private readonly tuning: CombatTuning,
    initialLocale: Locale,
    private readonly callbacks: {
      onStart: () => void;
      onResume: () => void;
      onRematch: () => void;
      onToggleMute: () => void;
      onToggleAtmosphere: () => void;
      onResetTuning: () => void;
      onSelectLocale: (locale: Locale) => void;
    },
  ) {
    this.root = container;
    this.currentLocale = initialLocale;
    const t = getMessages(initialLocale);

    this.root.innerHTML = `
      <div class="hud-layer">
        <div id="player-bars" class="player-bars hidden">
          <div id="hero-name" class="hero-name">${t.heroName}</div>
          <div class="bar-track hp-track">
            <div id="hp-trail" class="bar-trail"></div>
            <div id="hp-fill" class="bar-fill hp-fill"></div>
          </div>
          <div class="bar-track stam-track"><div id="stam-fill" class="bar-fill stam-fill"></div></div>
          <div class="quick-row">
            <div id="flask-badge" class="badge"></div>
            <div id="mare-badge" class="badge badge-dim"></div>
          </div>
          <div id="status-badges" class="status-badges"></div>
        </div>

        <div id="lock-reticle" class="lock-reticle hidden"></div>
        <div id="interact-prompt" class="interact-prompt hidden"></div>
        <div id="toast-box" class="toast-box hidden"></div>

        <div id="boss-bar-wrap" class="boss-bar-wrap hidden">
          <div class="boss-title-row">
            <span id="boss-name" class="boss-name">${t.bossName}</span>
            <div class="boss-meta-right">
              <span id="boss-dmg-tally" class="boss-dmg-tally hidden"></span>
              <span id="boss-subtitle" class="boss-sub"></span>
            </div>
          </div>
          <div class="bar-track boss-hp-track">
            <div id="boss-hp-trail" class="bar-trail"></div>
            <div id="boss-hp-fill" class="bar-fill boss-hp-fill"></div>
          </div>
          <div class="bar-track boss-posture-track"><div id="boss-posture-fill" class="bar-fill boss-posture-fill"></div></div>
        </div>

        <div id="control-strip" class="control-strip"></div>
        <button id="build-badge" class="build-badge" type="button"></button>

        <div id="title-screen" class="overlay-screen">
          <div class="panel title-panel">
            <div class="panel-topbar panel-topbar-end">
              ${renderLangSwitch(t.languageSelectorLabel)}
            </div>
            <div id="title-eyebrow" class="eyebrow"></div>
            <h1 id="title-main"></h1>
            <h2 id="title-sub"></h2>
            <p id="title-lead" class="lead"></p>
            <div id="title-controls" class="controls-grid compact-grid"></div>
            <div class="btn-row">
              <button id="btn-start" type="button" class="btn-primary"></button>
              <button id="btn-title-sky" type="button" class="btn-secondary"></button>
            </div>
          </div>
        </div>

        <div id="pause-screen" class="overlay-screen hidden">
          <div class="panel">
            <div class="panel-topbar panel-topbar-between">
              <h2 id="pause-heading"></h2>
              ${renderLangSwitch(t.languageSelectorLabel)}
            </div>
            <div id="pause-controls" class="controls-grid"></div>
            <div class="btn-row">
              <button id="btn-resume" type="button" class="btn-primary"></button>
              <button id="btn-pause-sky" type="button" class="btn-secondary"></button>
              <button id="btn-mute" type="button" class="btn-secondary"></button>
              <button id="btn-pause-rematch" type="button" class="btn-secondary"></button>
            </div>
          </div>
        </div>

        <div id="end-screen" class="souls-end-screen hidden">
          <div class="souls-banner">
            <h1 id="end-title"></h1>
            <p id="end-subtitle" class="souls-end-sub"></p>
          </div>
          <div id="end-actions" class="souls-end-actions hidden">
            <button id="btn-rematch" type="button" class="btn-souls-retry"></button>
          </div>
        </div>

        <div id="tuner-drawer" class="tuner-drawer hidden">
          <div class="tuner-header">
            <span id="tuner-title"></span>
            <button id="btn-tuner-reset" type="button" class="btn-tiny"></button>
          </div>
          <div id="tuner-fields" class="tuner-fields"></div>
        </div>
      </div>
    `;

    this.titleScreen = this.q('#title-screen');
    this.pauseScreen = this.q('#pause-screen');
    this.endScreen = this.q('#end-screen');
    this.endTitle = this.q('#end-title');
    this.endSubtitle = this.q('#end-subtitle');
    this.endActions = this.q('#end-actions');
    this.endBtn = this.q('#btn-rematch');
    this.playerBars = this.q('#player-bars');
    this.hpFill = this.q('#hp-fill');
    this.hpTrail = this.q('#hp-trail');
    this.stamFill = this.q('#stam-fill');
    this.flaskBadge = this.q('#flask-badge');
    this.mareBadge = this.q('#mare-badge');
    this.statusBadges = this.q('#status-badges');
    this.bossBarWrap = this.q('#boss-bar-wrap');
    this.bossHpFill = this.q('#boss-hp-fill');
    this.bossHpTrail = this.q('#boss-hp-trail');
    this.bossDmgTally = this.q('#boss-dmg-tally');
    this.bossPostureFill = this.q('#boss-posture-fill');
    this.bossSubtitle = this.q('#boss-subtitle');
    this.reticle = this.q('#lock-reticle');
    this.interactPrompt = this.q('#interact-prompt');
    this.toastBox = this.q('#toast-box');
    this.controlStrip = this.q('#control-strip');
    this.tunerDrawer = this.q('#tuner-drawer');

    this.q('#btn-start').addEventListener('click', () => this.callbacks.onStart());
    this.q('#btn-resume').addEventListener('click', () => this.callbacks.onResume());
    this.q('#btn-rematch').addEventListener('click', () => this.callbacks.onRematch());
    this.q('#btn-pause-rematch').addEventListener('click', () => this.callbacks.onRematch());
    this.q('#btn-mute').addEventListener('click', () => this.callbacks.onToggleMute());
    this.q('#btn-title-sky').addEventListener('click', () => this.callbacks.onToggleAtmosphere());
    this.q('#btn-pause-sky').addEventListener('click', () => this.callbacks.onToggleAtmosphere());
    this.q('#btn-tuner-reset').addEventListener('click', () => {
      this.callbacks.onResetTuning();
      this.syncTunerInputs();
    });

    this.root.querySelectorAll<HTMLButtonElement>('.lang-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.locale;
        if (next === 'en' || next === 'lv') {
          this.callbacks.onSelectLocale(next);
        }
      });
    });

    this.buildTunerInputs();
    this.setLocale(initialLocale);
  }

  private q(selector: string): HTMLElement {
    const el = this.root.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`Missing HUD element ${selector}`);
    return el;
  }

  private buildTunerInputs(): void {
    const t = getMessages(this.currentLocale);
    const fields = this.q('#tuner-fields');
    fields.innerHTML = '';

    for (const f of TUNER_NUMERIC_FIELDS) {
      const row = document.createElement('label');
      row.className = 'tuner-row';
      row.innerHTML = `
        <span data-label="${f.key}">${t.tunerFields[f.key]}</span>
        <input type="range" data-key="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}" value="${this.tuning[f.key]}" />
        <em data-val="${f.key}">${this.tuning[f.key].toFixed(2)}</em>
      `;
      const input = row.querySelector('input')!;
      const em = row.querySelector('em')!;
      input.addEventListener('input', () => {
        const val = parseFloat(input.value);
        this.tuning[f.key] = val;
        em.textContent = val.toFixed(2);
      });
      fields.appendChild(row);
    }

    const boolRow = document.createElement('label');
    boolRow.className = 'tuner-row tuner-check';
    boolRow.innerHTML = `
      <span id="tuner-roll-label">${t.tunerRollOnPress}</span>
      <input type="checkbox" data-bool="rollOnPressGamepad" ${this.tuning.rollOnPressGamepad ? 'checked' : ''} />
    `;
    const cb = boolRow.querySelector('input')!;
    cb.addEventListener('change', () => {
      this.tuning.rollOnPressGamepad = cb.checked;
    });
    fields.appendChild(boolRow);

    const skyRow = document.createElement('label');
    skyRow.className = 'tuner-row tuner-check';
    skyRow.innerHTML = `
      <span id="tuner-sky-label">${t.tunerAtmosphere}</span>
      <button id="btn-tuner-sky" class="btn-tiny" type="button">${t.skyDay}</button>
    `;
    skyRow.querySelector('#btn-tuner-sky')!.addEventListener('click', () => {
      this.callbacks.onToggleAtmosphere();
    });
    fields.appendChild(skyRow);

    const langRow = document.createElement('label');
    langRow.className = 'tuner-row tuner-check';
    langRow.innerHTML = `
      <span id="tuner-lang-label">${t.tunerLanguage}</span>
      <button id="btn-tuner-lang" class="btn-tiny" type="button">${t.languageShortName}</button>
    `;
    langRow.querySelector('#btn-tuner-lang')!.addEventListener('click', () => {
      this.callbacks.onSelectLocale(this.currentLocale === 'en' ? 'lv' : 'en');
    });
    fields.appendChild(langRow);
  }

  setLocale(locale: Locale): void {
    this.currentLocale = locale;
    const t = getMessages(locale);

    this.q('#hero-name').textContent = t.heroName;
    this.q('#boss-name').textContent = t.bossName;

    this.q('#title-eyebrow').textContent = t.titleEyebrow;
    this.q('#title-main').textContent = t.titleMain;
    this.q('#title-sub').textContent = t.titleSub;
    this.q('#title-lead').innerHTML = t.titleLeadHtml;
    this.q('#title-controls').innerHTML = renderControlsColumns(
      t.titleGamepadHeading,
      t.titleGamepadControls,
      t.titleKbmHeading,
      t.titleKbmControls,
    );
    this.q('#btn-start').textContent = t.startBtn;

    this.q('#pause-heading').textContent = t.pauseHeading;
    this.q('#pause-controls').innerHTML = renderControlsColumns(
      t.pauseGamepadHeading,
      t.pauseGamepadControls,
      t.pauseKbmHeading,
      t.pauseKbmControls,
    );
    this.q('#btn-resume').textContent = t.resumeBtn;
    this.q('#btn-pause-rematch').textContent = t.resetRunBtn;

    this.q('#tuner-title').textContent = t.tunerTitle;
    this.q('#btn-tuner-reset').textContent = t.tunerReset;
    this.q('#tuner-roll-label').textContent = t.tunerRollOnPress;
    this.q('#tuner-sky-label').textContent = t.tunerAtmosphere;
    this.q('#tuner-lang-label').textContent = t.tunerLanguage;
    this.q('#btn-tuner-lang').textContent = t.languageShortName;

    for (const f of TUNER_NUMERIC_FIELDS) {
      const labelEl = this.tunerDrawer.querySelector<HTMLElement>(`span[data-label="${f.key}"]`);
      if (labelEl) {
        labelEl.textContent = t.tunerFields[f.key];
      }
    }

    this.root.querySelectorAll<HTMLElement>('.lang-switch').forEach((group) => {
      group.setAttribute('aria-label', t.languageSelectorLabel);
    });
    this.root.querySelectorAll<HTMLButtonElement>('.lang-btn').forEach((btn) => {
      const active = btn.dataset.locale === locale;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  syncTunerInputs(): void {
    const ranges = this.tunerDrawer.querySelectorAll<HTMLInputElement>('input[type="range"]');
    ranges.forEach((inp) => {
      const key = inp.dataset.key as keyof CombatTuning;
      const val = Number(this.tuning[key]);
      inp.value = String(val);
      const em = this.tunerDrawer.querySelector<HTMLElement>(`em[data-val="${key}"]`);
      if (em) em.textContent = val.toFixed(2);
    });
    const cb = this.tunerDrawer.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (cb) cb.checked = this.tuning.rollOnPressGamepad;
  }

  showToast(text: string, duration = 3.2): void {
    this.toastBox.textContent = text;
    this.toastBox.classList.remove('hidden');
    this.toastTimer = duration;
  }

  recordBossDamage(amount: number, emphasized = false): void {
    if (this.comboTimer <= 0) {
      this.comboDamage = amount;
    } else {
      this.comboDamage += amount;
    }
    this.comboTimer = 1.8;
    this.comboPopTimer = 0.14;
    this.bossDmgTally.textContent = String(this.comboDamage);
    this.bossDmgTally.classList.remove('hidden');
    this.bossDmgTally.classList.toggle('tally-crit', emphasized);
    this.bossDmgTally.classList.add('tally-pop');
  }

  resetBarsAndTally(): void {
    this.hpTrailPct = 100;
    this.hpTrailHold = 0;
    this.bossTrailPct = 100;
    this.bossTrailHold = 0;
    this.comboDamage = 0;
    this.comboTimer = 0;
    this.comboPopTimer = 0;
    this.bossDmgTally.classList.add('hidden');
    this.bossDmgTally.classList.remove('tally-crit', 'tally-pop');
  }

  update(dt: number, snap: HudSnapshot): void {
    if (snap.locale !== this.currentLocale) {
      this.setLocale(snap.locale);
    }
    const t = getMessages(snap.locale);

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastBox.classList.add('hidden');
      }
    }

    this.titleScreen.classList.toggle('hidden', snap.screen !== 'title');
    this.pauseScreen.classList.toggle('hidden', snap.screen !== 'paused');
    const showEndBanner =
      (snap.screen === 'dead' && snap.endScreenElapsed >= 1.15) ||
      (snap.screen === 'victory' && snap.endScreenElapsed >= 1.55);
    this.endScreen.classList.toggle('hidden', !showEndBanner);
    this.endScreen.classList.toggle('is-dead', snap.screen === 'dead');
    this.endScreen.classList.toggle('is-victory', snap.screen === 'victory');
    const showEndActions =
      (snap.screen === 'dead' && snap.endScreenElapsed >= 2.35) ||
      (snap.screen === 'victory' && snap.endScreenElapsed >= 2.85);
    this.endActions.classList.toggle('hidden', !showEndActions);

    this.playerBars.classList.toggle('hidden', snap.screen === 'title' || snap.screen === 'dead');
    this.tunerDrawer.classList.toggle('hidden', !snap.tunerOpen);

    if (snap.screen === 'dead') {
      this.endTitle.textContent = t.endDeadTitle;
      this.endSubtitle.textContent = t.endDeadSub;
      this.endBtn.textContent = t.endDeadBtn;
    } else if (snap.screen === 'victory') {
      this.endTitle.textContent = t.endVictoryTitle;
      this.endSubtitle.textContent = t.endVictorySub;
      this.endBtn.textContent = t.endVictoryBtn;
    }

    const muteBtn = this.q('#btn-mute');
    muteBtn.textContent = snap.muted ? t.unmuteAudio : t.muteAudio;

    const skyLabel = snap.atmosphere === 'day' ? t.skyBtnDay : t.skyBtnNight;
    this.q('#btn-title-sky').textContent = skyLabel;
    this.q('#btn-pause-sky').textContent = skyLabel;
    this.q('#btn-tuner-sky').textContent = snap.atmosphere === 'day' ? t.skyDay : t.skyNight;

    // Bars + Elden Ring trailing damage chunks
    const hpPct = Math.max(0, (snap.hp / snap.maxHp) * 100);
    if (hpPct < this.hpTrailPct - 0.1) {
      if (this.hpTrailHold <= 0) this.hpTrailHold = 0.42;
    }
    if (hpPct >= this.hpTrailPct) {
      this.hpTrailPct = hpPct;
      this.hpTrailHold = 0;
    } else if (this.hpTrailHold > 0) {
      this.hpTrailHold = Math.max(0, this.hpTrailHold - dt);
    } else {
      this.hpTrailPct = Math.max(hpPct, this.hpTrailPct - 38 * dt);
    }
    this.hpTrail.style.width = `${this.hpTrailPct}%`;
    this.hpFill.style.width = `${hpPct}%`;
    this.stamFill.style.width = `${Math.max(0, (snap.stamina / snap.staminaMax) * 100)}%`;
    this.stamFill.classList.toggle('stam-chill', snap.witchChillTimer > 0);

    this.flaskBadge.textContent = t.flaskBadge(snap.flasks, snap.maxFlasks);
    this.flaskBadge.classList.toggle('badge-dim', snap.flasks <= 0);

    if (snap.mareCharges > 0) {
      const mareBtn =
        snap.activeDevice === 'gamepad'
          ? snap.gamepadLayout === 'playstation'
            ? 'L2'
            : 'LT'
          : 'X';
      this.mareBadge.textContent = t.mareReady(mareBtn);
      this.mareBadge.classList.remove('badge-dim');
      this.mareBadge.classList.add('badge-gold');
    } else {
      this.mareBadge.textContent = snap.desecratedRun ? t.mareOffended : t.mareEmpty;
      this.mareBadge.classList.add('badge-dim');
      this.mareBadge.classList.remove('badge-gold');
    }

    const badges: string[] = [];
    if (snap.discernmentActive) {
      badges.push(`<span class="status-pill pill-amber">${t.statusDiscernment}</span>`);
    }
    if (snap.witchChillTimer > 0) {
      badges.push(
        `<span class="status-pill pill-green">${t.statusWitchChill(Math.ceil(snap.witchChillTimer))}</span>`,
      );
    }
    this.statusBadges.innerHTML = badges.join('');

    // Boss bar + trailing damage chunk + combo tally
    this.bossBarWrap.classList.toggle('hidden', !snap.bossActive || snap.screen === 'title');
    if (this.comboPopTimer > 0) {
      this.comboPopTimer = Math.max(0, this.comboPopTimer - dt);
      if (this.comboPopTimer === 0) {
        this.bossDmgTally.classList.remove('tally-pop');
      }
    }
    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (this.comboTimer === 0) {
        this.comboDamage = 0;
        this.bossDmgTally.classList.add('hidden');
      }
    }

    if (snap.bossActive) {
      const bossHpPct = Math.max(0, (snap.bossHp / snap.bossMaxHp) * 100);
      if (bossHpPct < this.bossTrailPct - 0.1 && this.bossTrailHold <= 0) {
        this.bossTrailHold = 0.42;
      }
      if (bossHpPct >= this.bossTrailPct) {
        this.bossTrailPct = bossHpPct;
        this.bossTrailHold = 0;
      } else if (this.bossTrailHold > 0) {
        this.bossTrailHold = Math.max(0, this.bossTrailHold - dt);
      } else {
        this.bossTrailPct = Math.max(bossHpPct, this.bossTrailPct - 38 * dt);
      }
      this.bossHpTrail.style.width = `${this.bossTrailPct}%`;
      this.bossHpFill.style.width = `${bossHpPct}%`;
      const posturePct = snap.bossStaggered
        ? 100
        : Math.min(100, (snap.bossPosture / snap.bossMaxPosture) * 100);
      this.bossPostureFill.style.width = `${posturePct}%`;
      this.bossPostureFill.classList.toggle('posture-staggered', snap.bossStaggered);
      const headsLeft = Math.max(0, 3 - snap.bossSeveredHeads);
      this.bossSubtitle.textContent = snap.bossStaggered
        ? t.bossStaggeredSub
        : snap.bossSeveredHeads > 0
          ? t.bossHeadsLeftSub(headsLeft, snap.bossPhase2)
          : snap.bossPhase2
            ? t.bossPhase2Sub
            : t.bossDefaultSub;
    }

    // Lock-on reticle
    const showReticle = snap.lockedOn && snap.reticlePos.visible && snap.screen === 'playing';
    this.reticle.classList.toggle('hidden', !showReticle);
    if (showReticle) {
      this.reticle.style.transform = `translate(${snap.reticlePos.x}px, ${snap.reticlePos.y}px)`;
    }

    // Crit / Shrine interact prompt (crit takes priority in combat)
    const activePrompt = snap.critPrompt ?? snap.shrinePrompt;
    const showPrompt = Boolean(activePrompt) && snap.screen === 'playing';
    this.interactPrompt.classList.toggle('hidden', !showPrompt);
    this.interactPrompt.classList.toggle('prompt-crit', Boolean(snap.critPrompt));
    if (showPrompt && activePrompt) {
      this.interactPrompt.textContent = activePrompt;
    }

    // Dynamic bottom-right control strip
    if (snap.activeDevice === 'gamepad') {
      if (snap.gamepadLayout === 'playstation') {
        this.controlStrip.innerHTML = `
          <span class="device-pill">${t.stripDualSensePill}</span>
          <span>${t.stripDualSenseText}</span>
        `;
      } else {
        this.controlStrip.innerHTML = `
          <span class="device-pill">${t.stripXboxPill}</span>
          <span>${t.stripXboxText}</span>
        `;
      }
    } else {
      this.controlStrip.innerHTML = `
        <span class="device-pill">${snap.gamepadConnected ? t.stripKbmPadReadyPill : t.stripKbmPill}</span>
        <span>${t.stripKbmText}</span>
      `;
    }
  }
}
