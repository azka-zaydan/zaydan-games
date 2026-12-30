import { expect, it } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings } from './settings';

it('has the documented defaults', () => {
  expect(DEFAULT_SETTINGS).toEqual({ secondsPerCard: 60, turnSeconds: null, jeda: true, jawaban: false, named: false, cardsEach: 3, sensitivity: 'normal', tiltMeans: 'nunduk-benar', fullscreen: true, sound: true, vibrate: true, gifMotion: true });
});
it('returns defaults for anything that is not an object', () => {
  for (const v of [undefined, null, 5, 'x', [], true]) expect(sanitizeSettings(v)).toEqual(DEFAULT_SETTINGS);
});
it('keeps valid fields and replaces invalid ones', () => {
  expect(sanitizeSettings({ secondsPerCard: 120, jeda: false, sensitivity: 'kalem', tiltMeans: 'dongak-benar', sound: 'yes', vibrate: 0, extra: 1 }))
    .toEqual({ ...DEFAULT_SETTINGS, secondsPerCard: 120, jeda: false, sensitivity: 'kalem', tiltMeans: 'dongak-benar' });
  expect(sanitizeSettings({ sensitivity: 'mati' }).sensitivity).toBe('mati');
  expect(sanitizeSettings({ sensitivity: 'off' }).sensitivity).toBe('normal');
  expect(sanitizeSettings({ secondsPerCard: null }).secondsPerCard).toBeNull();
  expect(sanitizeSettings({ secondsPerCard: 45 }).secondsPerCard).toBe(60);
  expect(sanitizeSettings({ secondsPerCard: '60' }).secondsPerCard).toBe(60);
});
it('keeps every allowed time per card and sensitivity', () => {
  for (const secondsPerCard of [30, 60, 90, 120, null]) {
    expect(sanitizeSettings({ secondsPerCard })).toEqual({ ...DEFAULT_SETTINGS, secondsPerCard });
  }
  for (const sensitivity of ['sensitif', 'normal', 'kalem', 'mati']) {
    expect(sanitizeSettings({ sensitivity })).toEqual({ ...DEFAULT_SETTINGS, sensitivity });
  }
});
it('reads every field, also from an object without a prototype', () => {
  const stored = { secondsPerCard: 30, turnSeconds: 90, jeda: false, jawaban: true, named: true, cardsEach: 5, sensitivity: 'sensitif', tiltMeans: 'dongak-benar', fullscreen: false, sound: false, vibrate: false, gifMotion: false };
  expect(sanitizeSettings(Object.assign(Object.create(null), stored))).toStrictEqual(stored);
});
it('reads cardsEach only when it is 0, 3, 4 or 5', () => {
  for (const cardsEach of [0, 3, 4, 5]) expect(sanitizeSettings({ cardsEach }).cardsEach).toBe(cardsEach);
  expect(sanitizeSettings({ cardsEach: 2 }).cardsEach).toBe(3);
  expect(sanitizeSettings({ cardsEach: '5' }).cardsEach).toBe(3);
  expect(sanitizeSettings({}).cardsEach).toBe(3);
});
it('reads turnSeconds only when it is 60, 90, 120 or null', () => {
  expect(DEFAULT_SETTINGS.turnSeconds).toBeNull();
  for (const turnSeconds of [60, 90, 120, null]) {
    expect(sanitizeSettings({ turnSeconds })).toEqual({ ...DEFAULT_SETTINGS, turnSeconds });
  }
  const others = { secondsPerCard: 30, jeda: false, jawaban: true, named: true, cardsEach: 5, sensitivity: 'kalem', tiltMeans: 'dongak-benar', fullscreen: false, sound: false, vibrate: false, gifMotion: false };
  for (const junk of [{ turnSeconds: 30 }, { turnSeconds: '60' }, { turnSeconds: 0 }, {}]) {
    expect(sanitizeSettings({ ...others, ...junk })).toEqual({ ...others, turnSeconds: null });
  }
});
it('moves GIFs unless a stored false says not to', () => {
  expect(DEFAULT_SETTINGS.gifMotion).toBe(true);
  expect(sanitizeSettings({}).gifMotion).toBe(true);
  expect(sanitizeSettings({ gifMotion: false }).gifMotion).toBe(false);
  expect(sanitizeSettings({ gifMotion: 'no' }).gifMotion).toBe(true);
});
it('leaves the answer screen off by default', () => {
  expect(DEFAULT_SETTINGS.jawaban).toBe(false);
});
it('drops a stored nonstop, which says nothing about the answer screen', () => {
  const settings = sanitizeSettings({ nonstop: true });
  expect(settings.jawaban).toBe(false);
  expect(settings).not.toHaveProperty('nonstop');
});
it('reads jawaban only from a boolean', () => {
  expect(sanitizeSettings({ jawaban: true }).jawaban).toBe(true);
  expect(sanitizeSettings({ jawaban: 'yes' }).jawaban).toBe(false);
});
it('never hands out the shared default object', () => {
  expect(sanitizeSettings({})).not.toBe(DEFAULT_SETTINGS);
  expect(sanitizeSettings(null)).not.toBe(DEFAULT_SETTINGS);
});
it('freezes the defaults but not what it returns', () => {
  expect(Object.isFrozen(DEFAULT_SETTINGS)).toBe(true);
  expect(Object.isFrozen(sanitizeSettings({}))).toBe(false);
});
