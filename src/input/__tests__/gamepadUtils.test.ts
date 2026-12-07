import { describe, it, expect } from 'vitest';
import { detectGamepadLayout, selectActiveGamepad } from '../inputManager.ts';
import { formatScreenshotFilename } from '../../ui/ScreenshotCapture.ts';

describe('detectGamepadLayout', () => {
  it('recognizes PlayStation DualSense / DualShock / Sony vendor IDs', () => {
    expect(
      detectGamepadLayout(
        'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
      ),
    ).toBe('playstation');
    expect(detectGamepadLayout('Sony Interactive Entertainment Wireless Controller')).toBe(
      'playstation',
    );
  });

  it('defaults other controllers to xbox layout', () => {
    expect(detectGamepadLayout('Xbox Wireless Controller (STANDARD GAMEPAD)')).toBe('xbox');
  });
});

describe('selectActiveGamepad', () => {
  it('prefers standard-mapped gamepad over non-standard slot-0 HID devices', () => {
    const virtualHid = { connected: true, mapping: '', id: 'Virtual HID' } as unknown as Gamepad;
    const dualSense = {
      connected: true,
      mapping: 'standard',
      id: 'DualSense Wireless Controller',
    } as unknown as Gamepad;

    expect(selectActiveGamepad([virtualHid, dualSense])).toBe(dualSense);
  });

  it('returns null when no connected gamepads exist', () => {
    const disconnected = { connected: false, mapping: 'standard', id: 'Pad' } as unknown as Gamepad;
    expect(selectActiveGamepad([null, disconnected])).toBeNull();
  });
});

describe('formatScreenshotFilename', () => {
  it('formats mareborne-YYYYMMDD-HHMMSS.png', () => {
    const date = new Date(2026, 11, 6, 16, 52, 9);
    expect(formatScreenshotFilename(date)).toBe('mareborne-20261206-165209.png');
  });
});
