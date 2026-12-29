import { expect, it } from 'vitest';
import type { PileCard } from '../deck/types';
import { canReceive, drawFor, nextTurn } from './deal';

const card = (key: string, authors: readonly string[] = []): PileCard => ({
  key,
  text: key,
  style: 'jelasin',
  authors,
});

it('deals in pile order when nobody is named', () => {
  const pile = [card('a'), card('b')];
  expect(drawFor(pile, null)).toEqual({ card: pile[0], rest: [pile[1]] });
  expect(drawFor([], null)).toBeNull();
  expect(nextTurn(pile, [], 0)).toBe(0);
  expect(nextTurn([], [], 0)).toBeNull();
});
it('never deals a player a card they wrote', () => {
  const pile = [card('x', ['Budi']), card('y', ['Sari']), card('z')];
  expect(drawFor(pile, 'Budi')).toEqual({ card: pile[1], rest: [pile[0], pile[2]] });
  expect(drawFor([card('x', ['Budi'])], 'Budi')).toBeNull();
});
it('leaves the pile it is given alone', () => {
  const pile = Object.freeze([card('a'), card('b')]);
  const drawn = drawFor(pile, null);
  expect(drawn?.rest).not.toBe(pile);
  expect(pile.map((c) => c.key)).toEqual(['a', 'b']);
});
it('matches author names exactly', () => {
  expect(canReceive(card('x', ['Budi']), 'budi')).toBe(true);
  expect(canReceive(card('x', ['Budi']), 'Budi')).toBe(false);
  expect(canReceive(card('x', ['Budi']), null)).toBe(true);
});
it('skips a player who can only receive their own cards', () => {
  expect(nextTurn([card('x', ['Budi'])], ['Budi', 'Sari', 'Tono'], 0)).toBe(1);
  expect(nextTurn([card('x', ['Sari'])], ['Budi', 'Sari'], 1)).toBe(0);
});
it('ends when nobody can receive what is left', () => {
  expect(nextTurn([card('x', ['Budi', 'Sari'])], ['Budi', 'Sari'], 0)).toBeNull();
  expect(nextTurn([], ['Budi', 'Sari'], 0)).toBeNull();
});
it('wraps the starting index', () => {
  expect(nextTurn([card('z')], ['Budi', 'Sari', 'Tono'], 5)).toBe(2);
});
