import type { CombatTuning } from '../combat/tuning.ts';

export type InputDevice = 'gamepad' | 'kbm';
export type GamepadLayout = 'playstation' | 'xbox';

interface HapticGamepad extends Omit<Gamepad, 'vibrationActuator' | 'hapticActuators'> {
  vibrationActuator?: {
    playEffect?: (
      type: string,
      params: {
        startDelay?: number;
        duration: number;
        weakMagnitude: number;
        strongMagnitude: number;
      },
    ) => Promise<string>;
  };
  hapticActuators?: Array<{
    pulse?: (value: number, duration: number) => Promise<boolean>;
  }>;
}

export interface FrameInput {
  activeDevice: InputDevice;
  gamepadConnected: boolean;
  gamepadLayout: GamepadLayout;
  gamepadLabel: string;
  moveX: number; // -1 (left) .. +1 (right)
  moveY: number; // -1 (forward) .. +1 (back)
  lookX: number; // camera delta yaw
  lookY: number; // camera delta pitch
  sprint: boolean;
  guard: boolean;
  guardJustPressed: boolean;
  attackLight: boolean;
  attackHeavy: boolean;
  roll: boolean;
  jump: boolean;
  heal: boolean;
  interact: boolean;
  mareCall: boolean;
  toggleLockOn: boolean;
  togglePause: boolean;
  toggleTuner: boolean;
  screenshot: boolean;
  confirmMenu: boolean;
}

export function detectGamepadLayout(padId: string): GamepadLayout {
  const id = padId.toLowerCase();
  if (
    id.includes('dualsense') ||
    id.includes('dualshock') ||
    id.includes('playstation') ||
    id.includes('sony') ||
    id.includes('054c')
  ) {
    return 'playstation';
  }
  return 'xbox';
}

export function selectActiveGamepad(pads: ArrayLike<Gamepad | null>): Gamepad | null {
  let fallback: Gamepad | null = null;
  for (let i = 0; i < pads.length; i++) {
    const pad = pads[i];
    if (!pad || !pad.connected) continue;
    if (pad.mapping === 'standard') return pad;
    if (!fallback) fallback = pad;
  }
  return fallback;
}

function applyRadialDeadzone(x: number, y: number, deadzone = 0.16): { x: number; y: number } {
  const mag = Math.hypot(x, y);
  if (mag < deadzone) return { x: 0, y: 0 };
  const scaled = Math.min(1, (mag - deadzone) / (1 - deadzone));
  return { x: (x / mag) * scaled, y: (y / mag) * scaled };
}

/**
 * Unified DualSense/Xbox Gamepad + Elden Ring-ergonomic Keyboard & Mouse input manager.
 * Includes macOS Meta-key sticking protection, standard-mapping pad selection,
 * dual-rumble haptics, and never traps gamepad players in Pointer Lock.
 */
export class InputManager {
  activeDevice: InputDevice = 'kbm';
  gamepadLayout: GamepadLayout = 'playstation';
  pointerLocked = false;

  private keysDown = new Set<string>();
  private keyPressed = new Set<string>();
  private mouseDown = new Set<number>();
  private mousePressed = new Set<number>();
  private mouseDeltaX = 0;
  private mouseDeltaY = 0;

  private prevButtons: boolean[] = [];
  private circleHoldTime = 0;
  private circleWasDown = false;
  private circleTriggeredSprint = false;
  private l3SprintLatched = false;

  private rumblePriorityUntil = 0;
  private lastAmbientRumbleAt = 0;

  private canvas: HTMLElement | null = null;
  private allowPointerLock = false;

  constructor() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    window.addEventListener('contextmenu', this.onContextMenu);
  }

  attachCanvas(canvas: HTMLElement): void {
    this.canvas = canvas;
    canvas.addEventListener('mousedown', this.onCanvasMouseDown);
  }

  setPointerLockAllowed(allowed: boolean): void {
    this.allowPointerLock = allowed;
    if (!allowed && document.pointerLockElement) {
      document.exitPointerLock();
    }
  }

  requestPointerLock(): void {
    if (this.canvas && this.allowPointerLock && this.activeDevice === 'kbm') {
      try {
        void Promise.resolve(this.canvas.requestPointerLock?.()).catch(() => {});
      } catch {
        // Ignore if browser rejects pointer lock outside direct gesture
      }
    }
  }

  private onCanvasMouseDown = (): void => {
    this.activeDevice = 'kbm';
    if (this.allowPointerLock && !document.pointerLockElement) {
      this.requestPointerLock();
    }
  };

  private onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
  };

  private onContextMenu = (e: MouseEvent): void => {
    if (this.allowPointerLock || e.target === this.canvas) {
      e.preventDefault();
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    // Never hijack browser shortcuts (Cmd/Ctrl/Alt+R/W/T/etc.)
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const code = e.code;
    if (
      code === 'Space' ||
      code === 'Tab' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'F2'
    ) {
      e.preventDefault();
    }
    this.activeDevice = 'kbm';
    if (!this.keysDown.has(code)) {
      this.keyPressed.add(code);
    }
    this.keysDown.add(code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.key === 'Meta') {
      // macOS browsers suppress keyup for letter keys pressed while Meta is held
      this.keysDown.clear();
      return;
    }
    this.keysDown.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.pointerLocked) {
      this.mouseDeltaX += e.movementX;
      this.mouseDeltaY += e.movementY;
      if (Math.abs(e.movementX) > 0 || Math.abs(e.movementY) > 0) {
        this.activeDevice = 'kbm';
      }
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.pointerLocked && e.target !== this.canvas) return;
    this.activeDevice = 'kbm';
    if (!this.mouseDown.has(e.button)) {
      this.mousePressed.add(e.button);
    }
    this.mouseDown.add(e.button);
  };

  private onMouseUp = (e: MouseEvent): void => {
    this.mouseDown.delete(e.button);
  };

  private onBlur = (): void => {
    this.keysDown.clear();
    this.keyPressed.clear();
    this.mouseDown.clear();
    this.mousePressed.clear();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.onBlur();
    }
  };

  private findGamepad(): Gamepad | null {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    return selectActiveGamepad(navigator.getGamepads());
  }

  poll(dt: number, tuning: CombatTuning): FrameInput {
    const pad = this.findGamepad();
    let gamepadUsed = false;

    let gpMoveX = 0;
    let gpMoveY = 0;
    let gpLookX = 0;
    let gpLookY = 0;
    let gpSprint = false;
    let gpGuard = false;
    let gpGuardPressed = false;
    let gpLight = false;
    let gpHeavy = false;
    let gpRoll = false;
    let gpJump = false;
    let gpHeal = false;
    let gpInteract = false;
    let gpMare = false;
    let gpLock = false;
    let gpPause = false;
    let gpScreenshot = false;
    let gpConfirm = false;

    if (pad) {
      this.gamepadLayout = detectGamepadLayout(pad.id);

      const ls = applyRadialDeadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0, 0.16);
      const rs = applyRadialDeadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0, 0.16);
      gpMoveX = ls.x;
      gpMoveY = ls.y;
      gpLookX = rs.x * 2.8 * dt;
      gpLookY = rs.y * 1.9 * dt;

      if (
        Math.abs(ls.x) > 0.05 ||
        Math.abs(ls.y) > 0.05 ||
        Math.abs(rs.x) > 0.05 ||
        Math.abs(rs.y) > 0.05
      ) {
        gamepadUsed = true;
      }

      const isBtnDown = (idx: number): boolean => {
        const b = pad.buttons[idx];
        if (!b) return false;
        if (idx === 6 || idx === 7) {
          if (b.value > 0) {
            const was = this.prevButtons[idx] ?? false;
            return was ? b.value > 0.12 : b.value > 0.26;
          }
          return b.pressed;
        }
        return b.pressed || b.value > 0.35;
      };

      const justPressed = (idx: number): boolean => {
        const down = isBtnDown(idx);
        const was = this.prevButtons[idx] ?? false;
        return down && !was;
      };

      for (let i = 0; i < pad.buttons.length; i++) {
        if (isBtnDown(i)) {
          gamepadUsed = true;
          break;
        }
      }

      // Standard mapping:
      // 0: Cross/A, 1: Circle/B, 2: Square/X, 3: Triangle/Y
      // 4: L1/LB, 5: R1/RB, 6: L2/LT, 7: R2/RT, 8: Create/Share/View, 9: Options/Menu, 10: L3, 11: R3
      gpLight = justPressed(5);
      gpHeavy = justPressed(7);
      gpGuard = isBtnDown(4);
      gpGuardPressed = justPressed(4);
      gpHeal = justPressed(2);
      gpInteract = justPressed(3);
      gpMare = justPressed(6);
      gpScreenshot = justPressed(8);
      gpPause = justPressed(9);
      gpLock = justPressed(11);
      gpJump = justPressed(0);
      gpConfirm = justPressed(0);

      const circleDown = isBtnDown(1);
      if (tuning.rollOnPressGamepad) {
        if (justPressed(1)) {
          gpRoll = true;
          this.l3SprintLatched = false;
        }
        if (circleDown) {
          this.circleHoldTime += dt;
        } else {
          this.circleHoldTime = 0;
        }
        if (justPressed(10)) {
          this.l3SprintLatched = !this.l3SprintLatched;
        }
        if (Math.hypot(gpMoveX, gpMoveY) < 0.15) {
          this.l3SprintLatched = false;
        }
        gpSprint =
          isBtnDown(10) || this.l3SprintLatched || (circleDown && this.circleHoldTime >= 0.38);
      } else {
        if (circleDown) {
          this.circleHoldTime += dt;
          if (this.circleHoldTime >= 0.13) {
            this.circleTriggeredSprint = true;
            gpSprint = true;
          }
        } else if (this.circleWasDown) {
          if (!this.circleTriggeredSprint) {
            gpRoll = true;
          }
          this.circleHoldTime = 0;
          this.circleTriggeredSprint = false;
        }
        this.circleWasDown = circleDown;
        if (isBtnDown(10)) gpSprint = true;
      }

      for (let i = 0; i < pad.buttons.length; i++) {
        this.prevButtons[i] = isBtnDown(i);
      }
    } else {
      this.prevButtons.length = 0;
      this.circleHoldTime = 0;
      this.circleWasDown = false;
      this.circleTriggeredSprint = false;
      this.l3SprintLatched = false;
    }

    if (gamepadUsed) {
      this.activeDevice = 'gamepad';
    }

    let kbMoveX = 0;
    let kbMoveY = 0;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) kbMoveX -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) kbMoveX += 1;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) kbMoveY -= 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) kbMoveY += 1;
    const kbMag = Math.hypot(kbMoveX, kbMoveY);
    if (kbMag > 1) {
      kbMoveX /= kbMag;
      kbMoveY /= kbMag;
    }

    const kbLookX = this.mouseDeltaX * 0.0024;
    const kbLookY = this.mouseDeltaY * 0.0021;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;

    const shiftDown = this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight');
    const kbSprint = shiftDown && kbMag > 0.1;
    const kbRoll = this.keyPressed.has('Space');
    const kbJump = this.keyPressed.has('KeyF');
    const kbLight = this.mousePressed.has(0) && !shiftDown;
    const kbHeavy =
      this.keyPressed.has('KeyC') ||
      (this.mousePressed.has(0) && shiftDown) ||
      this.mousePressed.has(3);
    const kbGuard = this.mouseDown.has(2);
    const kbGuardPressed = this.mousePressed.has(2);
    const kbHeal = this.keyPressed.has('KeyR');
    const kbInteract = this.keyPressed.has('KeyE');
    const kbMare = this.keyPressed.has('KeyX') || this.keyPressed.has('KeyG');
    const kbLock = this.keyPressed.has('KeyQ') || this.mousePressed.has(1);
    const kbPause = this.keyPressed.has('Tab') || this.keyPressed.has('Escape');
    const kbTuner = this.keyPressed.has('Backquote');
    const kbScreenshot = this.keyPressed.has('F2');
    const kbConfirm = this.keyPressed.has('Enter') || this.keyPressed.has('Space');

    this.keyPressed.clear();
    this.mousePressed.clear();

    const moveX = Math.abs(gpMoveX) > Math.abs(kbMoveX) ? gpMoveX : kbMoveX;
    const moveY = Math.abs(gpMoveY) > Math.abs(kbMoveY) ? gpMoveY : kbMoveY;

    return {
      activeDevice: this.activeDevice,
      gamepadConnected: Boolean(pad),
      gamepadLayout: this.gamepadLayout,
      gamepadLabel: pad?.id ?? '',
      moveX,
      moveY,
      lookX: gpLookX + kbLookX,
      lookY: gpLookY + kbLookY,
      sprint: gpSprint || kbSprint,
      guard: gpGuard || kbGuard,
      guardJustPressed: gpGuardPressed || kbGuardPressed,
      attackLight: gpLight || kbLight,
      attackHeavy: gpHeavy || kbHeavy,
      roll: gpRoll || kbRoll,
      jump: gpJump || kbJump,
      heal: gpHeal || kbHeal,
      interact: gpInteract || kbInteract,
      mareCall: gpMare || kbMare,
      toggleLockOn: gpLock || kbLock,
      togglePause: gpPause || kbPause,
      toggleTuner: kbTuner,
      screenshot: gpScreenshot || kbScreenshot,
      confirmMenu: gpConfirm || kbConfirm,
    };
  }

  /**
   * Triggers DualSense / Xbox dual-rumble haptic feedback via the HTML5 Gamepad API.
   * Combat impacts override subtle ambient pulses (such as Witch Shrine proximity buzz).
   */
  rumble(
    strongMagnitude: number,
    weakMagnitude: number,
    durationMs: number,
    isAmbient = false,
  ): void {
    const now = performance.now();
    if (isAmbient) {
      if (now < this.rumblePriorityUntil || now - this.lastAmbientRumbleAt < 110) {
        return;
      }
      this.lastAmbientRumbleAt = now;
    } else {
      this.rumblePriorityUntil = Math.max(this.rumblePriorityUntil, now + durationMs);
    }

    const pad = this.findGamepad() as HapticGamepad | null;
    if (!pad) return;

    const s = Math.max(0, Math.min(1, strongMagnitude));
    const w = Math.max(0, Math.min(1, weakMagnitude));

    if (pad.vibrationActuator && typeof pad.vibrationActuator.playEffect === 'function') {
      pad.vibrationActuator
        .playEffect('dual-rumble', {
          startDelay: 0,
          duration: durationMs,
          strongMagnitude: s,
          weakMagnitude: w,
        })
        .catch(() => {});
      return;
    }

    if (pad.hapticActuators?.[0] && typeof pad.hapticActuators[0].pulse === 'function') {
      pad.hapticActuators[0].pulse(Math.max(s, w), durationMs).catch(() => {});
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    window.removeEventListener('contextmenu', this.onContextMenu);
    if (this.canvas) {
      this.canvas.removeEventListener('mousedown', this.onCanvasMouseDown);
    }
  }
}
