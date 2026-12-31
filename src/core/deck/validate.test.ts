import { expect, it } from 'vitest';
import {
  CARD_TEXT_MAX,
  DECK_NAME_MAX,
  PLAYER_NAME_MAX,
  checkCardText,
  checkDeckName,
  checkPlayerName,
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
it('counts a text made only of unseen characters as empty, for cards, deck names and player names', () => {
  const empty = { ok: false, reason: 'empty' };
  expect(checkCardText('\u200d')).toEqual(empty);
  expect(checkCardText('\u00ad \u2060')).toEqual(empty);
  expect(checkDeckName('\u200e')).toEqual(empty);
  for (const char of ['\u00ad', '\u200c', '\u200d', '\u200e', '\u200f', '\u2060'])
    for (const check of [checkCardText, checkDeckName, checkPlayerName]) expect(check(`${char} ${char}`)).toEqual(empty);
});
it('counts a text made only of characters that turn or join others as empty too', () => {
  const ranges = [[0x202a, 0x202e], [0x2061, 0x2064], [0x2066, 0x206f]] as const;
  for (const [first, last] of ranges)
    for (let code = first; code <= last; code++) {
      const char = String.fromCodePoint(code);
      for (const check of [checkCardText, checkDeckName, checkPlayerName])
        expect(check(`${char} ${char}`), code.toString(16)).toEqual({ ok: false, reason: 'empty' });
      expect(checkCardText(`a${char}b`)).toEqual({ ok: true, text: `a${char}b` });
    }
});
it('takes texts that differ only by unseen characters as the same', () => {
  for (const char of ['\u00ad', '\u200c', '\u200d', '\u200e', '\u200f', '\u202a', '\u202e', '\u2060', '\u2064', '\u2066', '\u206f'])
    for (const text of [`${char}Budi`, `Bu${char}di`, `Budi${char}`, `Budi ${char}`]) expect(textKey(text)).toBe('budi');
  // Between two spaces it leaves one, and between a letter and its accent nothing.
  expect(textKey('naik \u2060 motor')).toBe(textKey('naik motor'));
  expect(textKey('e\u200d\u0301')).toBe(textKey('\u00e9'));
});
it('tells emoji that are joined from the same ones side by side', () => {
  const pairs = [
    ['\u{1F469}\u200d\u{1F680}', '\u{1F469}\u{1F680}'],
    ['\u{1F43B}\u200d\u2744\ufe0f', '\u{1F43B}\u2744\ufe0f'],
    ['\u{1F3F3}\ufe0f\u200d\u{1F308}', '\u{1F3F3}\ufe0f\u{1F308}'],
    ['\u{1F469}\u{1F3FD}\u200d\u{1F680}', '\u{1F469}\u{1F3FD}\u{1F680}'],
  ];
  for (const [joined, apart] of pairs) expect(textKey(joined), joined).not.toBe(textKey(apart));
  for (const text of ['a\u200db', '\u200dab', 'ab\u200d', 'a\u200d\u200cb']) expect(textKey(text)).toBe('ab');
  expect(textKey('\u{1F680} a\u200db')).toBe('\u{1F680} ab');
});
it('keeps unseen characters inside a text that shows something', () => {
  const family = '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}';
  expect(checkCardText(family)).toEqual({ ok: true, text: family });
  expect(checkCardText('a\u200db')).toEqual({ ok: true, text: 'a\u200db' });
});
it('limits player names to 20 code points, trimmed and with single spaces', () => {
  expect(PLAYER_NAME_MAX).toBe(20);
  expect(checkPlayerName('\u{1F600}'.repeat(20))).toEqual({ ok: true, text: '\u{1F600}'.repeat(20) });
  expect(checkPlayerName('n'.repeat(21))).toEqual({ ok: false, reason: 'too-long' });
  expect(checkPlayerName('  Budi \t  Santoso ')).toEqual({ ok: true, text: 'Budi Santoso' });
});
