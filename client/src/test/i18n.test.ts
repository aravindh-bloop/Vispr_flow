import { describe, expect, it } from 'vitest';
import { asLang, fill, LANG_NAMES, MODE_NAMES, say, setTanglish, t } from '../i18n';

describe('i18n', () => {
  it('t(): native + English; English has no native line', () => {
    expect(t('yes', 'ta')).toEqual(['ஆமா', 'Yes']);
    expect(t('yes', 'hi')).toEqual(['हाँ', 'Yes']);
    expect(t('yes', 'en')).toEqual([null, 'Yes']);
  });
  it('Tamil + English mode uses Tanglish labels for Tamil, and turns off again', () => {
    setTanglish(true);
    expect(t('yes', 'ta')[0]).toBe('Aama');
    setTanglish(false);
    expect(t('yes', 'ta')[0]).toBe('ஆமா');
  });
  it('fill() and say() replace {placeholders}, leaving unknown ones', () => {
    expect(fill('Hi {name}, {n} left {x}', { name: 'Ravi', n: 3 })).toBe('Hi Ravi, 3 left {x}');
    expect(say('helpOnWay', 'en', { name: 'Lakshmi' })).toContain('Lakshmi');
  });
  it('asLang() falls back to English; names exist for every mode', () => {
    expect([asLang('ta'), asLang('hi'), asLang('te'), asLang(undefined)]).toEqual(['ta', 'hi', 'en', 'en']);
    expect(Object.keys(LANG_NAMES).sort()).toEqual(['en', 'hi', 'ta']);
    expect(MODE_NAMES.tg).toBe('Tamil + English');
  });
});
