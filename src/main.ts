import * as THREE from 'three';
import './styles.css';
import { createKurbadsRig } from './art/kurbadsModel.ts';
import { createTrisgalvisRig } from './art/trisgalvisModel.ts';
import { MareAssistSequence, createMareRig } from './art/mareModel.ts';
import { createArena, type AtmosphereMode } from './world/arena.ts';
import { ShrinesManager } from './world/shrines.ts';
import { createTuning, DEFAULT_TUNING } from './combat/tuning.ts';
import { clampToPlayableBounds, separateCircles } from './combat/combatMath.ts';
import { PlayerController } from './combat/playerController.ts';
import { BossController } from './combat/bossController.ts';
import { InputManager } from './input/inputManager.ts';
import { SoulsCamera } from './camera/soulsCamera.ts';
import { CameraOcclusionController } from './camera/cameraOcclusion.ts';
import { SoundEngine } from './audio/soundEngine.ts';
import { VfxSystem, WeaponTrail } from './vfx/particles.ts';
import { HudOverlay, type HudSnapshot } from './ui/hud.ts';
import { BuildBadge } from './ui/BuildBadge.ts';
import { captureGameScreenshot } from './ui/ScreenshotCapture.ts';
import { getMessages, loadInitialLocale, saveLocale, type Locale } from './i18n/index.ts';

let fallbackReloadBound = false;

function showWebglFallback(kicker: string, title: string, desc: string): void {
  const overlay = document.getElementById('webgl-fallback');
  if (!overlay) return;
  const kickerEl = document.getElementById('webgl-fallback-kicker');
  const titleEl = document.getElementById('webgl-fallback-title');
  const descEl = document.getElementById('webgl-fallback-desc');
  if (kickerEl) kickerEl.textContent = kicker;
  if (titleEl) titleEl.textContent = title;
  if (descEl) descEl.textContent = desc;
  if (!fallbackReloadBound) {
    fallbackReloadBound = true;
    document.getElementById('webgl-fallback-reload')?.addEventListener('click', () => {
      window.location.reload();
    });
  }
  overlay.classList.remove('hidden');
}

function hideWebglFallback(): void {
  document.getElementById('webgl-fallback')?.classList.add('hidden');
}

function hideBootLoader(): void {
  const loader = document.getElementById('boot-loader');
  if (!loader || loader.classList.contains('hidden')) return;
  loader.classList.add('hidden');
  window.setTimeout(() => loader.remove(), 350);
}

function applyDocumentLocale(locale: Locale): void {
  const t = getMessages(locale);
  document.documentElement.lang = locale;
  document.title = t.pageTitle;

  const loader = document.getElementById('boot-loader');
  if (loader) {
    loader.setAttribute('aria-label', t.bootAriaLabel);
    const bootTitle = loader.querySelector('.boot-title');
    const bootSub = loader.querySelector('.boot-sub');
    if (bootTitle) bootTitle.textContent = t.bootTitle;
    if (bootSub) bootSub.textContent = t.bootSub;
  }

  const reloadBtn = document.getElementById('webgl-fallback-reload');
  if (reloadBtn) {
    reloadBtn.textContent = t.webglReload;
  }
}

function bootGame(): void {
  let locale = loadInitialLocale();
  applyDocumentLocale(locale);

  try {
    const appEl = document.getElementById('app')!;
    const hudEl = document.getElementById('hud-root')!;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    appEl.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const arena = createArena(scene);
    let atmosphere: AtmosphereMode = 'day';
    try {
      const saved = localStorage.getItem('mareborne_atmosphere');
      if (saved === 'night' || saved === 'day') {
        atmosphere = saved;
      }
    } catch {
      // Ignore storage restrictions
    }
    arena.setAtmosphere(atmosphere, renderer);

    function toggleAtmosphere(): void {
      atmosphere = atmosphere === 'day' ? 'night' : 'day';
      try {
        localStorage.setItem('mareborne_atmosphere', atmosphere);
      } catch {
        // Ignore storage restrictions
      }
      arena.setAtmosphere(atmosphere, renderer);
      hud.showToast(
        atmosphere === 'day'
          ? getMessages(locale).toastAtmosphereDay
          : getMessages(locale).toastAtmosphereNight,
        2.2,
      );
    }
    const shrines = new ShrinesManager(scene);

    const cameraOcclusion = new CameraOcclusionController();
    cameraOcclusion.registerAll(arena.occluders);
    cameraOcclusion.registerAll(shrines.getOccluders());

    const kurbadsRig = createKurbadsRig();
    scene.add(kurbadsRig.root);

    const trisgalvisRig = createTrisgalvisRig();
    scene.add(trisgalvisRig.root);
    scene.add(trisgalvisRig.flailRoot);

    const mareRig = createMareRig();
    scene.add(mareRig.root);
    const mareAssist = new MareAssistSequence(mareRig);

    const tuning = createTuning();
    const player = new PlayerController(kurbadsRig);
    const boss = new BossController(trisgalvisRig);
    const input = new InputManager();
    input.attachCanvas(renderer.domElement);

    const soulsCam = new SoulsCamera(window.innerWidth / window.innerHeight, tuning.cameraFov);
    soulsCam.reset(player.position);

    const audio = new SoundEngine();
    const vfx = new VfxSystem(scene);
    const playerTrail = new WeaponTrail(scene, 0xffc966);
    const bossTrail = new WeaponTrail(scene, 0xff4e1a);

    type GameScreen = 'title' | 'playing' | 'paused' | 'dead' | 'victory';
    let screen: GameScreen = 'title';
    let arenaLocked = false;
    let hitstopTimer = 0;
    let tunerOpen = false;
    let simTime = 0;
    let endScreenTimer = 0;
    let skipGameplayThisFrame = false;

    function resetRun(): void {
      renderer.domElement.classList.remove('canvas-dead');
      cameraOcclusion.reset();
      player.reset(tuning.staminaMax);
      boss.reset();
      shrines.reset(true);
      mareAssist.reset();
      playerTrail.clear();
      bossTrail.clear();
      vfx.clear();
      soulsCam.reset(player.position);
      arenaLocked = false;
      hitstopTimer = 0;
      endScreenTimer = 0;
      skipGameplayThisFrame = true;
      screen = 'playing';
      input.setPointerLockAllowed(true);
      if (input.activeDevice === 'kbm') {
        input.requestPointerLock();
      }
      hud.resetBarsAndTally();
      hud.showToast(getMessages(locale).toastApproachShrines, 4.2);
    }

    function setLocale(next: Locale): void {
      if (next === locale) return;
      locale = next;
      saveLocale(locale);
      applyDocumentLocale(locale);
      buildBadge.setLocale(locale);
      hud.setLocale(locale);
    }

    const hud = new HudOverlay(hudEl, tuning, locale, {
      onStart: () => {
        audio.unlock();
        resetRun();
      },
      onResume: () => {
        audio.unlock();
        skipGameplayThisFrame = true;
        screen = 'playing';
        input.setPointerLockAllowed(true);
        if (input.activeDevice === 'kbm') {
          input.requestPointerLock();
        }
      },
      onRematch: () => {
        audio.unlock();
        resetRun();
      },
      onToggleMute: () => {
        audio.setMuted(!audio.muted);
      },
      onToggleAtmosphere: toggleAtmosphere,
      onResetTuning: () => {
        Object.assign(tuning, DEFAULT_TUNING);
      },
      onSelectLocale: setLocale,
    });

    const buildBadge = new BuildBadge(locale);
    let contextLost = false;
    let rafId: number | null = null;
    let lastTime = performance.now();

    const onVisibilityChange = (): void => {
      if (document.hidden) {
        if (screen === 'playing') {
          screen = 'paused';
          input.setPointerLockAllowed(false);
        }
        audio.setSuspended(true);
      } else {
        lastTime = performance.now();
        if (!contextLost) {
          audio.setSuspended(false);
        }
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);

    window.addEventListener('beforeunload', () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      buildBadge.dispose();
      input.dispose();
      cameraOcclusion.dispose();
    });

    window.addEventListener('resize', () => {
      if (contextLost) return;
      renderer.setSize(window.innerWidth, window.innerHeight);
      soulsCam.setAspect(window.innerWidth / window.innerHeight);
    });

    renderer.domElement.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      contextLost = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (screen === 'playing') {
        screen = 'paused';
        input.setPointerLockAllowed(false);
      }
      audio.setSuspended(true);
      const tLost = getMessages(locale);
      showWebglFallback(tLost.webglLostKicker, tLost.webglLostTitle, tLost.webglLostDesc);
    });

    renderer.domElement.addEventListener('webglcontextrestored', () => {
      contextLost = false;
      hideWebglFallback();
      renderer.setSize(window.innerWidth, window.innerHeight);
      soulsCam.setAspect(window.innerWidth / window.innerHeight);
      lastTime = performance.now();
      if (!document.hidden) {
        audio.setSuspended(false);
      }
      if (rafId === null) {
        rafId = requestAnimationFrame(frame);
      }
    });

    const playerCallbacks = {
      onWhoosh: (heavy: boolean) => {
        audio.playWhoosh(heavy);
        soulsCam.addTrauma(heavy ? 0.14 : 0.06);
        input.rumble(heavy ? 0.22 : 0.09, heavy ? 0.18 : 0.12, heavy ? 75 : 42);
        vfx.spawnDustCloud(player.position, heavy ? 6 : 3, 1.2, 0.7);
      },
      onRoll: () => {
        audio.playRoll();
        vfx.spawnDustCloud(player.position, 5, 1.5, 0.8);
      },
      onDodge: (pos: THREE.Vector3) => {
        audio.playDodge();
        input.rumble(0.12, 0.35, 55);
        vfx.spawnBurst(pos, 0xdce8ff, 9, 3.6, 2.5, 0.72);
      },
      onJump: () => {
        audio.playJump();
        vfx.spawnDustCloud(player.position, 4, 1.3, 0.7);
      },
      onFootstep: (sprint: boolean) => {
        audio.playFootstep(sprint);
        if (sprint) {
          vfx.spawnDustCloud(player.position, 2, 0.7, 0.4);
        }
      },
      onJumpBootLand: (pos: THREE.Vector3) => {
        audio.playFootstep(true);
        input.rumble(0.28, 0.2, 55);
        soulsCam.addVerticalDip(-0.12);
        vfx.spawnDustCloud(pos, 5, 1.3, 0.6);
      },
      onJumpSlamLand: (pos: THREE.Vector3, heavy: boolean) => {
        if (heavy) {
          audio.playJumpHeavyCrash();
          input.rumble(1.0, 0.88, 250);
          hitstopTimer = Math.max(hitstopTimer, 0.068);
          soulsCam.addTrauma(0.72);
          soulsCam.addVerticalDip(-0.44);
          soulsCam.addFovPunch(-4.6);
          vfx.spawnJumpHeavyCrater(pos);
        } else {
          audio.playSlam();
          input.rumble(0.38, 0.32, 80);
          soulsCam.addTrauma(0.24);
          vfx.spawnDustCloud(pos, 9, 1.9, 1.1);
          vfx.spawnBurst(pos.clone().setY(0.1), 0xffcc77, 12, 4.8, 10.0, 0.85);
        }
      },
      onHeavySwingGroundSlam: (pos: THREE.Vector3, isHeavyR2: boolean) => {
        audio.playSlam();
        input.rumble(isHeavyR2 ? 0.55 : 0.32, isHeavyR2 ? 0.42 : 0.25, isHeavyR2 ? 125 : 80);
        soulsCam.addTrauma(isHeavyR2 ? 0.34 : 0.22);
        soulsCam.addFovPunch(isHeavyR2 ? -1.8 : -0.8);
        vfx.spawnShockwave(pos, 0xd89e52, isHeavyR2 ? 3.2 : 2.0, isHeavyR2 ? 0.34 : 0.28);
        vfx.spawnDustCloud(pos, isHeavyR2 ? 12 : 8, isHeavyR2 ? 2.4 : 1.8, isHeavyR2 ? 1.3 : 1.0);
        vfx.spawnDebris(pos, isHeavyR2 ? 10 : 4);
      },
      onCritStart: () => {
        boss.beginCriticalHit();
        soulsCam.addFovPunch(-4.5);
        audio.playWhoosh(true);
      },
      onCritStrike: (stage: 1 | 2, hitPoint: THREE.Vector3) => {
        const isFinal = stage === 2;
        const dmg = isFinal ? 240 : 110;
        const hitFromDir = new THREE.Vector3().subVectors(boss.position, player.position).setY(0);
        if (hitFromDir.lengthSq() > 0.001) hitFromDir.normalize();
        const res = boss.applyCriticalHit(dmg, isFinal, hitFromDir, bossCallbacks);
        audio.playCritImpact(isFinal);
        input.rumble(isFinal ? 1.0 : 0.72, isFinal ? 0.9 : 0.65, isFinal ? 260 : 120);
        hitstopTimer = isFinal ? 0.15 : 0.075;
        soulsCam.addTrauma(isFinal ? 0.78 : 0.42);
        soulsCam.addFovPunch(isFinal ? -4.2 : -1.8);
        vfx.spawnHitImpact(hitPoint, true, true, hitFromDir, dmg);
        if (isFinal) {
          vfx.spawnShockwave(boss.position.clone().setY(0.1), 0xffcc55, 5.2, 0.45);
          vfx.spawnDebris(boss.position.clone().setY(0.2), 12);
        }
        hud.recordBossDamage(dmg, true);
        if (res.killed) {
          hitstopTimer = 0.16;
        }
      },
      onHealComplete: () => {
        audio.playHeal();
        input.rumble(0.18, 0.25, 70);
        vfx.spawnBurst(player.position.clone().setY(1.2), 0x89d67e, 14, 3.2, 1.5, 0.85);
      },
      onMareCall: () => {
        audio.playMareCall();
        input.rumble(0.45, 0.55, 140);
        boss.notifyMareIncoming();
        mareAssist.trigger(player.position, boss.position);
        vfx.spawnBurst(player.position.clone().setY(1.2), 0xffcf70, 16, 4.0, 2.0, 1.0);
      },
      onDeflect: (pos: THREE.Vector3) => {
        audio.playDeflect();
        input.rumble(0.35, 0.95, 110);
        hitstopTimer = tuning.hitstopDeflectMs / 1000;
        soulsCam.addTrauma(0.45);
        soulsCam.addFovPunch(-2.4);
        vfx.spawnBurst(pos, 0xfff0b0, 18, 6.5, 7.0, 1.1);
        boss.addPostureOnly(28, bossCallbacks);
      },
      onBlock: (pos: THREE.Vector3, guardBreak: boolean) => {
        audio.playBlock(guardBreak);
        input.rumble(guardBreak ? 0.9 : 0.4, guardBreak ? 0.8 : 0.4, guardBreak ? 260 : 90);
        soulsCam.addTrauma(guardBreak ? 0.55 : 0.25);
        vfx.spawnBurst(pos, guardBreak ? 0xff6230 : 0xc7ccd1, 12, 4.5, 8.0, 0.9);
        if (guardBreak) {
          hud.showToast(getMessages(locale).toastGuardBroken, 1.8);
        }
      },
      onDamaged: (pos: THREE.Vector3) => {
        audio.playHit(true);
        input.rumble(0.75, 0.5, 180);
        soulsCam.addTrauma(0.5);
        vfx.spawnBurst(pos, 0xb82424, 14, 5.2, 9.5, 1.0);
      },
      onPoiseBreak: (pos: THREE.Vector3) => {
        audio.playSlam();
        input.rumble(0.95, 0.75, 280);
        soulsCam.addTrauma(0.68);
        vfx.spawnDustCloud(pos.clone().setY(0.1), 10, 2.2, 1.4);
        vfx.spawnBurst(pos, 0xd43b2a, 18, 6.2, 10.0, 1.15);
        hud.showToast(getMessages(locale).toastPoiseBroken, 1.6);
      },
      onDeath: () => {
        audio.playDeathToll();
        renderer.domElement.classList.add('canvas-dead');
        input.rumble(1.0, 0.7, 340);
        screen = 'dead';
        endScreenTimer = 0;
        player.lockedOn = false;
        input.setPointerLockAllowed(false);
      },
      onDeathBeat: (beat: 'knee' | 'collapse', pos: THREE.Vector3) => {
        audio.playBodyCollapse(false, beat === 'knee');
        soulsCam.addTrauma(beat === 'knee' ? 0.14 : 0.28);
        input.rumble(beat === 'knee' ? 0.25 : 0.45, beat === 'knee' ? 0.15 : 0.3, 120);
        vfx.spawnDustCloud(pos, beat === 'knee' ? 5 : 9, 1.4, 0.7);
      },
      onDeathDissolveStart: () => {
        audio.playDustDissolve(false);
      },
      onDeathDissolveTick: (points: THREE.Vector3[], _progress: number, finalBurst: boolean) => {
        vfx.spawnDissolveDust(points, 'kurbads', finalBurst);
      },
    };

    const bossCallbacks = {
      onTell: (delayed: boolean) => {
        audio.playBossTell(delayed);
      },
      onChainRattle: () => {
        audio.playChainRattle();
      },
      onChainSlamImpact: (pos: THREE.Vector3) => {
        audio.playColossalSlam();
        input.rumble(0.95, 0.78, 240);
        soulsCam.addTrauma(0.66);
        vfx.spawnChainSlamImpact(pos);
      },
      onChainScrape: () => {
        audio.playChainScrape();
      },
      onChainDragSpark: (pos: THREE.Vector3, dragDir: THREE.Vector3) => {
        vfx.spawnDragSparks(pos, dragDir);
      },
      onSlamImpact: (
        pos: THREE.Vector3,
        radius: number,
        colossal = false,
        duration = 0.38,
        minRadius = 0.55,
      ) => {
        if (colossal) {
          audio.playColossalSlam();
          input.rumble(1.0, 0.85, 320);
          soulsCam.addTrauma(0.82);
          vfx.spawnShockwave(pos, 0xff6220, radius, duration, minRadius);
          vfx.spawnDustCloud(pos, 22, 4.2, 2.4);
          vfx.spawnDebris(pos, 18);
          vfx.spawnBurst(pos, 0xff9a44, 28, 6.8, 10.5, 1.35);
        } else {
          audio.playSlam();
          input.rumble(0.85, 0.65, 220);
          soulsCam.addTrauma(0.55);
          vfx.spawnShockwave(pos, 0xff8232, radius, duration, minRadius);
          vfx.spawnDustCloud(pos, 12, 2.8, 1.6);
          vfx.spawnDebris(pos, 10);
          vfx.spawnBurst(pos, 0x8f7960, 16, 5.0, 11.0, 1.2);
        }
      },
      onColossalWarning: (pos: THREE.Vector3 | null, progress: number) => {
        vfx.setSlamWarning(pos, progress);
      },
      onJumpTakeoff: (pos: THREE.Vector3) => {
        audio.playBossJumpTakeoff();
        input.rumble(0.45, 0.35, 130);
        soulsCam.addTrauma(0.24);
        vfx.spawnBossJumpTakeoff(pos);
      },
      onJumpSlamLand: (pos: THREE.Vector3, radius: number, duration: number, minRadius: number) => {
        audio.playBossJumpTremor();
        input.rumble(1.0, 0.92, 340);
        hitstopTimer = Math.max(hitstopTimer, 0.055);
        soulsCam.addTrauma(0.88);
        soulsCam.addVerticalDip(-0.52);
        soulsCam.addFovPunch(-5.2);
        vfx.spawnBossJumpTremor(pos, radius, duration, minRadius);
      },
      onPhase2Roar: (pos: THREE.Vector3) => {
        audio.playStaggerBreak();
        input.rumble(0.85, 0.65, 240);
        soulsCam.addTrauma(0.7);
        vfx.spawnShockwave(pos, 0xff511a, 6.5);
        vfx.spawnDustCloud(pos.clone().setY(0.2), 18, 3.8, 2.2);
        vfx.spawnDebris(pos.clone().setY(0.2), 12);
        vfx.spawnBurst(pos, 0xff7029, 26, 7.0, 4.0, 1.3);
        hud.showToast(getMessages(locale).toastBossPhase2, 2.8);
      },
      onStaggerBreak: (pos: THREE.Vector3) => {
        audio.playStaggerBreak();
        input.rumble(0.85, 0.75, 220);
        hitstopTimer = 0.085;
        soulsCam.addTrauma(0.5);
        vfx.spawnBurst(pos, 0xffe075, 22, 6.0, 5.0, 1.25);
        hud.showToast(getMessages(locale).toastPostureBroken, 2.6);
      },
      onCauterizedStumpEmber: (pos: THREE.Vector3) => {
        vfx.spawnStumpEmber(pos);
      },
      onDeath: (pos: THREE.Vector3) => {
        vfx.setSlamWarning(null);
        audio.playBossDeathToll();
        audio.playSlam();
        input.rumble(1.0, 0.85, 360);
        hitstopTimer = 0.14;
        soulsCam.addTrauma(0.8);
        vfx.spawnBurst(pos.clone().setY(1.6), 0xffcc70, 34, 6.5, 4.0, 1.35);
        screen = 'victory';
        endScreenTimer = 0;
        player.lockedOn = false;
        input.setPointerLockAllowed(false);
      },
      onDeathBeat: (beat: 'knee' | 'collapse', pos: THREE.Vector3) => {
        if (beat === 'knee') {
          audio.playBodyCollapse(true, true);
          soulsCam.addTrauma(0.55);
          input.rumble(0.7, 0.5, 160);
          vfx.spawnDustCloud(pos, 14, 3.0, 1.6);
          vfx.spawnShockwave(pos, 0x9c8b73, 4.2, 0.4);
        } else {
          audio.playBodyCollapse(true, false);
          soulsCam.addTrauma(0.85);
          input.rumble(1.0, 0.8, 280);
          vfx.spawnDustCloud(pos, 24, 4.5, 2.4);
          vfx.spawnDebris(pos, 12);
          vfx.spawnShockwave(pos, 0xd8a85a, 6.2, 0.55);
        }
      },
      onDeathDissolveStart: () => {
        audio.playDustDissolve(true);
      },
      onDeathDissolveTick: (points: THREE.Vector3[], _progress: number, finalBurst: boolean) => {
        vfx.spawnDissolveDust(points, 'trisgalvis', finalBurst);
      },
    };

    function frame(now: number): void {
      if (contextLost) return;
      rafId = requestAnimationFrame(frame);
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(rawDt, 0.05);
      buildBadge.updateFps(rawDt);

      const frameInput = input.poll(dt, tuning);

      if (
        frameInput.attackLight ||
        frameInput.attackHeavy ||
        frameInput.roll ||
        frameInput.jump ||
        frameInput.confirmMenu ||
        frameInput.interact
      ) {
        audio.unlock();
      }

      if (frameInput.toggleTuner) {
        tunerOpen = !tunerOpen;
        if (tunerOpen) {
          input.setPointerLockAllowed(false);
        } else if (screen === 'playing') {
          input.setPointerLockAllowed(true);
        }
      }

      if (screen === 'title') {
        if (frameInput.confirmMenu) {
          resetRun();
        }
      } else if (screen === 'paused') {
        if (frameInput.togglePause) {
          skipGameplayThisFrame = true;
          screen = 'playing';
          input.setPointerLockAllowed(true);
          if (input.activeDevice === 'kbm') input.requestPointerLock();
        }
      } else if (screen === 'dead' || screen === 'victory') {
        endScreenTimer += dt;
        const minConfirmWait = screen === 'dead' ? 2.0 : 2.2;
        if (endScreenTimer > minConfirmWait && frameInput.confirmMenu) {
          resetRun();
        }
      } else if (screen === 'playing') {
        if (frameInput.togglePause) {
          screen = 'paused';
          input.setPointerLockAllowed(false);
        }
      }

      // Always update arena braziers & VFX even during hitstop / overlays
      simTime += dt;
      arena.update(simTime, arenaLocked, dt);
      shrines.update(simTime, dt);
      vfx.update(dt);

      let activeShrinePrompt: string | null = null;

      if (skipGameplayThisFrame) {
        skipGameplayThisFrame = false;
        player.clearInputBuffer();
      } else if (screen === 'playing') {
        const bossDist = player.position.distanceTo(boss.position);
        if (frameInput.toggleLockOn) {
          if (player.lockedOn) {
            player.lockedOn = false;
          } else if (boss.state !== 'dead' && bossDist <= 34) {
            player.lockedOn = true;
          }
        }
        if (player.lockedOn && (boss.state === 'dead' || bossDist > 38)) {
          player.lockedOn = false;
        }

        // Spatial witch warning buzz + ambient rumble along approach path
        const witchProx = arenaLocked ? 0 : shrines.getWitchProximity(player.position);
        audio.setWitchProximity(witchProx);
        if (witchProx > 0.35) {
          input.rumble(0, 0.12 * witchProx, 65, true);
        }

        // Check nearby shrines before boss gate
        const nearShrine = arenaLocked ? null : shrines.getNearestInteractable(player.position);
        if (nearShrine) {
          const btn =
            frameInput.activeDevice === 'gamepad'
              ? frameInput.gamepadLayout === 'playstation'
                ? '△'
                : 'Y'
              : 'E';
          activeShrinePrompt = getMessages(locale).shrinePrompt(btn);
          if (frameInput.interact) {
            const res = shrines.resolveAction(nearShrine, 'interact');
            if (res?.outcome === 'mare_blessed') {
              player.mareCharges += res.mareChargesDelta;
              audio.playHeal();
              vfx.spawnBurst(nearShrine.position.clone().setY(1.4), 0xffd166, 20, 4.5, 3.0, 1.1);
              hud.showToast(getMessages(locale).toastMareBlessed, 3.6);
            } else if (res?.outcome === 'witch_trap') {
              audio.playWitchTrap();
              vfx.spawnBurst(nearShrine.position.clone().setY(1.4), 0x4ba363, 22, 5.0, 4.0, 1.2);
              player.applyDirectTrapDamage(res.hpDamage, res.witchChillDuration, playerCallbacks);
              hud.showToast(getMessages(locale).toastWitchTrap, 3.6);
            }
          }
        }

        // Buffer combat button edges BEFORE hitstop check so rolls pressed during freeze never drop
        player.bufferInputs(frameInput);

        if (hitstopTimer > 0) {
          hitstopTimer = Math.max(0, hitstopTimer - dt);
          player.advanceClockOnly(dt);
        } else {
          player.update(
            dt,
            frameInput,
            soulsCam.yaw,
            boss.position,
            arenaLocked,
            tuning,
            playerCallbacks,
            boss.canBeCritted(player.position),
            boss.getCritSpotWorldPos(),
          );

          // Lock threshold gate & wake Trīsgalvis once Kurbads steps inside (never force lock-on)
          if (!arenaLocked && player.position.z < 17.4) {
            arenaLocked = true;
            audio.setWitchProximity(0);
            boss.wake();
            hud.showToast(getMessages(locale).toastBossWake, 3.0);
          }

          // Check player melee strike on shrines (anti-cheese discernment check)
          if (!arenaLocked && player.isWeaponActive()) {
            const spec = player.getActiveAttackSpec();
            if (spec) {
              const struck = shrines.checkStrikeHit(
                player.position,
                player.yaw,
                spec.range,
                spec.halfAngle,
              );
              if (struck) {
                if (struck.resolution.outcome === 'witch_exposed') {
                  player.discernmentBonus = struck.resolution.discernmentBonus;
                  audio.playMimicBloodSplat();
                  hitstopTimer = Math.max(hitstopTimer, 0.065);
                  soulsCam.addTrauma(0.46);
                  soulsCam.addFovPunch(-1.8);
                  input.rumble(0.65, 0.45, 160);
                  const impactDir = new THREE.Vector3(
                    struck.shrine.position.x - player.position.x,
                    0,
                    struck.shrine.position.z - player.position.z,
                  );
                  if (impactDir.lengthSq() < 1e-4) {
                    impactDir.set(Math.sin(player.yaw), 0, Math.cos(player.yaw));
                  } else {
                    impactDir.normalize();
                  }
                  vfx.spawnShrineBloodSpray(struck.shrine.position.clone().setY(1.05), impactDir);
                  const mareStillIntact = shrines.shrines.some(
                    (s) => s.kind === 'mare' && s.status === 'intact',
                  );
                  hud.showToast(getMessages(locale).toastWitchExposed(mareStillIntact), 3.8);
                } else if (struck.resolution.outcome === 'mare_desecrated') {
                  player.desecratedRun = true;
                  audio.playBlock(true);
                  vfx.spawnBurst(
                    struck.shrine.position.clone().setY(1.4),
                    0x7d7668,
                    16,
                    4.0,
                    7.0,
                    1.0,
                  );
                  hud.showToast(getMessages(locale).toastMareDesecrated, 3.6);
                }
              }
            }
          }

          // Check player melee hit on Trīsgalvis
          const bossHit = player.tryHitBoss(
            boss.position,
            boss.state === 'staggered',
            boss.state !== 'dead',
            tuning,
          );
          if (bossHit) {
            const wasStaggered = boss.state === 'staggered';
            const hitFromDir = new THREE.Vector3()
              .subVectors(boss.position, player.position)
              .setY(0);
            if (hitFromDir.lengthSq() > 0.001) hitFromDir.normalize();
            const res = boss.takeHit(
              bossHit.damage,
              bossHit.postureDamage,
              bossCallbacks,
              bossHit.heavy,
              hitFromDir,
            );
            const isCrit = wasStaggered || res.staggered;
            audio.playHit(bossHit.heavy, isCrit);
            input.rumble(
              bossHit.heavy ? 0.78 : 0.38,
              bossHit.heavy ? 0.65 : 0.55,
              bossHit.heavy ? 150 : 85,
            );
            hitstopTimer = (bossHit.heavy ? tuning.hitstopHeavyMs : tuning.hitstopLightMs) / 1000;
            if (player.state === 'attack_jump_heavy') {
              hitstopTimer = Math.max(hitstopTimer, 0.155);
              soulsCam.addVerticalDip(-0.22);
              soulsCam.addTrauma(0.24);
              soulsCam.addFovPunch(-1.8);
            }
            soulsCam.addTrauma(isCrit ? 0.55 : bossHit.heavy ? 0.42 : 0.24);
            soulsCam.addFovPunch(bossHit.heavy || isCrit ? -2.8 : -1.1);
            vfx.spawnHitImpact(bossHit.hitPoint, bossHit.heavy, isCrit, hitFromDir, bossHit.damage);
            hud.recordBossDamage(bossHit.damage, isCrit || bossHit.heavy);
            if (res.killed) {
              hitstopTimer = 0.14;
            }
          }

          // Update boss AI & check boss hit on Kurbads
          const playerHit = boss.update(
            dt,
            player.position,
            player.state !== 'dead',
            tuning,
            bossCallbacks,
          );
          if (playerHit) {
            player.receiveBossAttack(
              boss.position,
              playerHit.damage,
              playerHit.isSlam,
              tuning,
              playerCallbacks,
            );
          }

          // Separate Kurbads and 5.5m colossus Trīsgalvis bodies cleanly around his ankles
          if (boss.state !== 'dead' && !boss.isAirborne() && player.state !== 'attack_crit') {
            const sep = separateCircles(
              { x: player.position.x, z: player.position.z },
              0.58,
              { x: boss.position.x, z: boss.position.z },
              1.65,
              0.9,
            );
            if (sep.separated) {
              const pClamped = clampToPlayableBounds(sep.a.x, sep.a.z, arenaLocked);
              player.position.x = pClamped.x;
              player.position.z = pClamped.z;
              kurbadsRig.root.position.copy(player.position);

              const bClamped = clampToPlayableBounds(sep.b.x, sep.b.z, true);
              boss.position.x = bClamped.x;
              boss.position.z = bClamped.z;
              trisgalvisRig.root.position.copy(boss.position);
            }
          }

          // Update Mare Assist sequence
          mareAssist.update(dt, boss.position, boss.getMareKickTargetWorldPos(), {
            onFrontPlant: (pos) => {
              audio.playMareHoofPlant();
              vfx.spawnDustCloud(pos, 8, 1.9, 1.0);
              soulsCam.addTrauma(0.18);
              input.rumble(0.32, 0.22, 75);
            },
            onKickImpact: (impactPos, kickDir) => {
              const res = boss.forceMareKick(120, 65, kickDir, bossCallbacks);
              if (res.damageDealt <= 0) {
                vfx.spawnMareHeadKickImpact(impactPos, kickDir, false);
                return;
              }

              audio.playMareHeadKick(res.headSevered);
              hitstopTimer = Math.max(hitstopTimer, res.headSevered ? 0.165 : 0.095);
              soulsCam.addTrauma(res.headSevered ? 0.92 : 0.65);
              soulsCam.addVerticalDip(res.headSevered ? -0.36 : -0.18);
              soulsCam.addFovPunch(res.headSevered ? -5.0 : -2.6);
              input.rumble(1.0, res.headSevered ? 0.95 : 0.82, res.headSevered ? 340 : 240);
              const kickVfxPos = res.headSevered && res.headWorldPos ? res.headWorldPos : impactPos;
              vfx.spawnMareHeadKickImpact(kickVfxPos, kickDir, res.headSevered);

              if (res.headSevered && res.headWorldPos && res.headWorldQuat && res.headSpec) {
                vfx.spawnSeveredHead(
                  res.headWorldPos,
                  res.headWorldQuat,
                  kickDir,
                  res.headSpec.scale,
                  res.headSpec.hornSpread,
                );
                hud.showToast(getMessages(locale).toastHeadSevered, 4.2);
              } else if (!res.killed) {
                hud.showToast(getMessages(locale).toastMareKick, 3.2);
              }

              hud.recordBossDamage(res.damageDealt, true);
            },
            onFinish: () => {
              boss.clearMareIncoming();
            },
          });

          playerTrail.update(player.isTrailActive(), kurbadsRig.weaponBase, kurbadsRig.weaponTip);
          bossTrail.update(
            boss.isWeaponActive(),
            trisgalvisRig.weaponBase,
            trisgalvisRig.weaponTip,
          );
        }
      } else {
        const emptyInput = {
          ...frameInput,
          moveX: 0,
          moveY: 0,
          sprint: false,
          guard: false,
          attackLight: false,
          attackHeavy: false,
          roll: false,
          jump: false,
          heal: false,
          mareCall: false,
        };
        const isEndScreen = screen === 'dead' || screen === 'victory';
        player.update(
          isEndScreen ? dt : 0,
          emptyInput,
          soulsCam.yaw,
          boss.position,
          arenaLocked,
          tuning,
          playerCallbacks,
          false,
        );
        if (isEndScreen) {
          boss.update(dt, player.position, false, tuning, bossCallbacks);
          playerTrail.update(false, kurbadsRig.weaponBase, kurbadsRig.weaponTip);
          bossTrail.update(false, trisgalvisRig.weaponBase, trisgalvisRig.weaponTip);
        }
      }

      const cinematicMode =
        screen === 'dead'
          ? { mode: 'player_death' as const, focusPos: player.position }
          : screen === 'victory'
            ? { mode: 'boss_death' as const, focusPos: boss.position }
            : undefined;

      soulsCam.update(
        dt,
        player.position,
        boss.position,
        player.lockedOn && boss.state !== 'dead',
        screen === 'playing' ? frameInput.lookX : 0,
        screen === 'playing' ? frameInput.lookY : 0,
        tuning,
        screen === 'playing' && player.state === 'sprint',
        hitstopTimer > 0,
        cinematicMode,
      );

      const occlusionSecondaryTarget =
        (player.lockedOn && boss.state !== 'dead') || screen === 'victory'
          ? boss.getLockOnWorldPos()
          : undefined;
      cameraOcclusion.update(
        dt,
        soulsCam.camera.position,
        player.position,
        occlusionSecondaryTarget,
      );

      renderer.render(scene, soulsCam.camera);

      const reticlePos = soulsCam.projectToScreen(
        boss.getLockOnWorldPos(),
        window.innerWidth,
        window.innerHeight,
      );

      const critBtn =
        frameInput.activeDevice === 'gamepad'
          ? frameInput.gamepadLayout === 'playstation'
            ? 'R1'
            : 'RB'
          : 'LMB';
      const critPrompt =
        screen === 'playing' && boss.canBeCritted(player.position) && player.state !== 'attack_crit'
          ? getMessages(locale).critPrompt(critBtn)
          : null;

      const hudSnap: HudSnapshot = {
        screen,
        endScreenElapsed: endScreenTimer,
        hp: player.hp,
        maxHp: player.maxHp,
        stamina: player.stamina,
        staminaMax: tuning.staminaMax,
        flasks: player.flasks,
        maxFlasks: player.maxFlasks,
        mareCharges: player.mareCharges,
        discernmentActive: player.discernmentBonus > 0,
        witchChillTimer: player.witchChillTimer,
        desecratedRun: player.desecratedRun,
        bossActive: arenaLocked && boss.state !== 'dormant',
        bossHp: boss.hp,
        bossMaxHp: boss.maxHp,
        bossPosture: boss.posture,
        bossMaxPosture: boss.effectiveMaxPosture,
        bossPhase2: boss.phase2,
        bossStaggered: boss.state === 'staggered',
        bossSeveredHeads: boss.severedHeadCount,
        lockedOn: player.lockedOn && boss.state !== 'dead',
        reticlePos,
        shrinePrompt: activeShrinePrompt,
        critPrompt,
        activeDevice: frameInput.activeDevice,
        gamepadConnected: frameInput.gamepadConnected,
        gamepadLayout: frameInput.gamepadLayout,
        atmosphere,
        muted: audio.muted,
        tunerOpen,
        locale,
      };

      if (frameInput.screenshot) {
        void captureGameScreenshot(
          renderer,
          scene,
          soulsCam.camera,
          hudSnap,
          frameInput.activeDevice === 'kbm',
        ).then((res) => {
          if (res.savedToFile) {
            hud.showToast(
              getMessages(locale).toastScreenshotSaved(res.filename, res.copiedToClipboard),
              2.4,
            );
          }
        });
      }

      hud.update(dt, hudSnap);
    }

    frame(performance.now());
    hideBootLoader();
  } catch (error) {
    console.error('Failed to initialize MAREBORNE WebGL renderer:', error);
    hideBootLoader();
    document.getElementById('hud-root')?.classList.add('hidden');
    const tUnavailable = getMessages(locale);
    showWebglFallback(
      tUnavailable.webglUnavailableKicker,
      tUnavailable.webglUnavailableTitle,
      tUnavailable.webglUnavailableDesc,
    );
  }
}

bootGame();
