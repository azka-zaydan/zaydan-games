import { expect, it } from 'vitest';
import { deepFreeze } from '../test-support';
import { PLAYERS_MAX, PLAYERS_MIN, addPlayer, enoughPlayers, removePlayer, sanitizePlayers } from './players';

const names = (count: number): string[] => Array.from({ length: count }, (_, i) => `p${i + 1}`);

it('adds a player under the normalized name, unless it is empty, too long, taken or one too many', () => {
  expect(addPlayer([], ' Budi ')).toEqual({ ok: true, players: ['Budi'] });
  expect(addPlayer(['Budi'], 'budi')).toEqual({ ok: false, reason: 'taken' });
  expect(addPlayer(['Budi'], 'Bu\u200ddi')).toEqual({ ok: false, reason: 'taken' }); // shows the same name
  expect(addPlayer(names(12), '')).toEqual({ ok: false, reason: 'full' });
  expect(addPlayer([], '')).toEqual({ ok: false, reason: 'empty' });
  expect(addPlayer([], 'x'.repeat(21))).toEqual({ ok: false, reason: 'too-long' });
});
it('puts a new player last without changing the list it is given', () => {
  const players = deepFreeze(names(11));
  expect(addPlayer(players, 'Sari')).toEqual({ ok: true, players: [...names(11), 'Sari'] });
  expect(players).toEqual(names(11));
});
it('removes a player by name without changing the list it is given', () => {
  const players = deepFreeze(['Ani', 'Budi', 'Sari']);
  expect(removePlayer(players, 'Budi')).toEqual(['Ani', 'Sari']);
  expect(players).toEqual(['Ani', 'Budi', 'Sari']);
});
it('returns the same array when the name to remove is not in it', () => {
  const players = ['Ani', 'Budi'];
  expect(removePlayer(players, 'Sari')).toBe(players);
});
it('has enough players from 2 to 12', () => {
  expect([PLAYERS_MIN, PLAYERS_MAX]).toEqual([2, 12]);
  expect([1, 2, 12, 13].map((count) => enoughPlayers(names(count)))).toEqual([false, true, true, false]);
});
it('keeps only usable names from storage, each once and at most 12', () => {
  expect(sanitizePlayers(['Ani', 'ani', 5, '', 'x'.repeat(21), 'Budi'])).toEqual(['Ani', 'Budi']);
  expect(sanitizePlayers([' Ani  Putri ', null, '\u200d'])).toEqual(['Ani Putri']);
  expect(sanitizePlayers('Ani')).toEqual([]);
  expect(sanitizePlayers(undefined)).toEqual([]);
  expect(sanitizePlayers(names(14))).toEqual(names(12));
});
