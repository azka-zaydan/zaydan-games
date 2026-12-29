import { expect, it } from 'vitest';
import {
  CARD_TEXT_MAX,
  DECK_NAME_MAX,
  checkCardText,
  checkDeckName,
  normalizeText,
  textKey,
  textLength,
} from './validate';

it('collapses whitespace and trims', () => {
  expect(normalizeText('  Jokowi \n naik\tmotor ')).toBe('Jokowi naik motor');
});
it('removes control and invisible characters without leaving a space', () => {
  const removed = [
    '\u0000', '\u0008', '\u000B', '\u000C', '\u000E', '\u001F',
    '\u007F', '\u0085', '\u009F', '\u200B', '\uFEFF',
  ];
  for (const char of removed) expect(normalizeText(`a${char}b`)).toBe('ab');
});
it('composes characters and counts code points', () => {
  expect(normalizeText('e\u0301')).toBe('\u00e9');
  expect(textLength('\u{1F600}')).toBe(1);
});
it('gives the same result when normalized again', () => {
  for (const raw of ['e\u200B\u0301', '  a \u0000 b  ', '\uFEFFJokowi'])
    expect(normalizeText(normalizeText(raw))).toBe(normalizeText(raw));
  expect(normalizeText('e\u200B\u0301')).toBe('\u00e9');
});
it('rejects text that is empty once invisible characters are removed', () => {
  for (const raw of ['', '   ', '\n\t', '\u200B', '\uFEFF \u0000'])
    expect(checkCardText(raw)).toEqual({ ok: false, reason: 'empty' });
});
it('accepts 60 code points and rejects 61', () => {
  expect(CARD_TEXT_MAX).toBe(60);
  expect(checkCardText('a'.repeat(60))).toEqual({ ok: true, text: 'a'.repeat(60) });
  expect(checkCardText('a'.repeat(61))).toEqual({ ok: false, reason: 'too-long' });
  expect(checkCardText('\u{1F600}'.repeat(60)).ok).toBe(true);
  expect(checkCardText('\u{1F600}'.repeat(61))).toEqual({ ok: false, reason: 'too-long' });
});
it('returns the normalized text', () => {
  expect(checkCardText('  lagi   mancing ')).toEqual({ ok: true, text: 'lagi mancing' });
});
it('limits deck names to 40', () => {
  expect(DECK_NAME_MAX).toBe(40);
  expect(checkDeckName('n'.repeat(40)).ok).toBe(true);
  expect(checkDeckName('n'.repeat(41))).toEqual({ ok: false, reason: 'too-long' });
  expect(checkDeckName(' ')).toEqual({ ok: false, reason: 'empty' });
});
it('treats case and spacing as the same card', () => {
  expect(textKey('  JOKOWI ')).toBe(textKey('jokowi'));
  expect(textKey('Jokowi')).not.toBe(textKey('Jokowi 2'));
});
