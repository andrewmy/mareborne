import { describe, it, expect } from 'vitest';
import { detectLocale, en, getMessages, lv, normalizeLocaleTag, type Messages } from '../index.ts';

describe('normalizeLocaleTag', () => {
  it('recognizes Latvian and English BCP-47 tags regardless of region or case', () => {
    expect(normalizeLocaleTag('lv')).toBe('lv');
    expect(normalizeLocaleTag('lv-LV')).toBe('lv');
    expect(normalizeLocaleTag('LV_lv')).toBe('lv');
    expect(normalizeLocaleTag('en')).toBe('en');
    expect(normalizeLocaleTag('en-US')).toBe('en');
    expect(normalizeLocaleTag('EN_GB')).toBe('en');
  });

  it('returns null for unsupported or empty tags', () => {
    expect(normalizeLocaleTag('de-DE')).toBeNull();
    expect(normalizeLocaleTag('')).toBeNull();
    expect(normalizeLocaleTag('   ')).toBeNull();
    expect(normalizeLocaleTag(null)).toBeNull();
    expect(normalizeLocaleTag(undefined)).toBeNull();
  });
});

describe('detectLocale', () => {
  it('respects valid stored preference over browser accept languages', () => {
    expect(detectLocale({ stored: 'lv', languages: ['en-US', 'en'] })).toBe('lv');
    expect(detectLocale({ stored: 'en', languages: ['lv-LV', 'lv'] })).toBe('en');
  });

  it('ignores invalid stored preference and falls back to browser languages', () => {
    expect(detectLocale({ stored: 'fr', languages: ['lv-LV', 'en-US'] })).toBe('lv');
  });

  it('selects the highest-priority supported browser language', () => {
    expect(detectLocale({ languages: ['lv-LV', 'en-US'] })).toBe('lv');
    expect(detectLocale({ languages: ['en-US', 'lv-LV'] })).toBe('en');
    expect(detectLocale({ languages: ['de-DE', 'lv'] })).toBe('lv');
    expect(detectLocale({ languages: ['lt-LT', 'en-GB'] })).toBe('en');
  });

  it('falls back to navigator.language when languages array is empty or missing', () => {
    expect(detectLocale({ languages: [], language: 'lv-LV' })).toBe('lv');
    expect(detectLocale({ language: 'lv' })).toBe('lv');
  });

  it('defaults to English when no supported language matches', () => {
    expect(detectLocale({ languages: ['de-DE', 'fr-FR'], language: 'es-ES' })).toBe('en');
    expect(detectLocale({})).toBe('en');
  });
});

describe('i18n dictionaries', () => {
  it('resolves messages by locale', () => {
    expect(getMessages('en')).toBe(en);
    expect(getMessages('lv')).toBe(lv);
  });

  it('has non-empty strings for every static field and control entry in both locales', () => {
    for (const dict of [en, lv] satisfies Messages[]) {
      for (const [key, value] of Object.entries(dict)) {
        if (typeof value === 'string') {
          expect(value.trim().length, `empty string for ${key}`).toBeGreaterThan(0);
        } else if (Array.isArray(value)) {
          expect(value.length, `empty array for ${key}`).toBeGreaterThan(0);
          for (const item of value) {
            expect(item.keys.trim().length).toBeGreaterThan(0);
            expect(item.action.trim().length).toBeGreaterThan(0);
          }
        }
      }
      for (const [tunerKey, label] of Object.entries(dict.tunerFields)) {
        expect(label.trim().length, `empty tuner label for ${tunerKey}`).toBeGreaterThan(0);
      }
    }
  });

  it('handles boss remaining-head pluralization in both English and Latvian', () => {
    expect(en.bossHeadsLeftSub(1, false)).toBe('1 Head Left · Weakened');
    expect(en.bossHeadsLeftSub(2, true)).toBe('Phase II · 2 Heads Left · Weakened');

    expect(lv.bossHeadsLeftSub(1, false)).toBe('1 galva atlikusi · Novājināts');
    expect(lv.bossHeadsLeftSub(2, true)).toBe('II fāze · 2 galvas atlikušas · Novājināts');
  });

  it('keeps English and Latvian copy cleanly separated without mixed-language leaks', () => {
    const enFlat = [
      en.pageTitle,
      en.bootSub,
      en.titleMain,
      en.titleSub,
      en.titleLeadHtml,
      en.startBtn,
      en.endDeadTitle,
      en.endDeadSub,
      en.endVictoryTitle,
      en.endVictorySub,
      en.flaskBadge(3, 3),
      en.mareReady('L2'),
      en.statusDiscernment,
      en.statusWitchChill(5),
      en.bossDefaultSub,
      en.critPrompt('R1'),
      en.toastApproachShrines,
      en.toastMareBlessed,
      en.toastWitchTrap,
      en.toastWitchExposed(true),
      en.toastHeadSevered,
      en.toastMareKick,
    ].join('\n');

    const leakedLatvianTerms = [
      'Sēta',
      'SĒTA',
      'Zāles',
      'Māte',
      'MĀTES',
      'Vāle',
      'Atjautība',
      'ATJAUTĪBA',
      'Raganas',
      'RAGANAS',
      'TU KRITI',
      'KRITIS',
      'ĶĒVES DĒLS',
      'TRIECIENS',
      'GALVA NORAUTA',
    ];
    for (const term of leakedLatvianTerms) {
      expect(enFlat).not.toContain(term);
    }

    expect(lv.titleMain).toBe('ĶĒVES DĒLS');
    expect(lv.endDeadTitle).toBe('TU KRITI');
    expect(lv.endVictoryTitle).toBe('TRĪSGALVIS KRITIS');
    expect(lv.watermarkTitle).toBe('ĶĒVES DĒLS');
  });
});
