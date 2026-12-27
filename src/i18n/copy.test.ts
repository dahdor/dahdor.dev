import { describe, expect, test } from 'bun:test';

import { COPY, resolvePreferredLang } from './copy';

describe('i18n copy & locale resolution', () => {
  test('EN and ES dictionaries expose identical non-empty keys', () => {
    const enKeys = Object.keys(COPY.en).sort();
    const esKeys = Object.keys(COPY.es).sort();
    expect(enKeys).toEqual(esKeys);

    for (const key of enKeys) {
      expect(COPY.en[key as keyof typeof COPY.en].trim().length).toBeGreaterThan(0);
      expect(COPY.es[key as keyof typeof COPY.es].trim().length).toBeGreaterThan(0);
    }

    expect(COPY.en.title.startsWith('dahdor —')).toBe(true);
    expect(COPY.es.title.startsWith('dahdor —')).toBe(true);
  });

  test('saved preference overrides browser locales', () => {
    expect(resolvePreferredLang(['es-VE', 'es'], 'en')).toBe('en');
    expect(resolvePreferredLang(['en-US'], 'es')).toBe('es');
    expect(resolvePreferredLang(['es-VE'], 'fr')).toBe('es');
  });

  test('auto-detects Spanish and English in preference order with English fallback', () => {
    expect(resolvePreferredLang(['es-VE', 'en-US'])).toBe('es');
    expect(resolvePreferredLang(['fr-FR', 'es-ES', 'en'])).toBe('es');
    expect(resolvePreferredLang(['en-GB', 'es-VE'])).toBe('en');
    expect(resolvePreferredLang(['ja-JP', 'de-DE'])).toBe('en');
    expect(resolvePreferredLang([])).toBe('en');
  });
});
