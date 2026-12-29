import { expect, it } from 'vitest';
import { scoreboard, tally, type Outcome, type Result } from './results';

const result = (outcome: Outcome, player: string | null = null): Result => ({
  card: { key: 'a', text: 'a', style: 'jelasin', authors: [] },
  outcome,
  player,
});

it('counts nothing for no results', () => {
  expect(tally([])).toEqual({ benar: 0, lewat: 0, waktuAbis: 0 });
});
it('counts each outcome', () => {
  const outcomes: Outcome[] = ['benar', 'lewat', 'benar', 'waktu-abis', 'lewat', 'benar'];
  expect(tally(outcomes.map((o) => result(o)))).toEqual({ benar: 3, lewat: 2, waktuAbis: 1 });
});
it('lists every player, best first, and ignores anyone not listed', () => {
  const results = [
    result('lewat', 'Budi'),
    result('benar', 'Sari'),
    result('benar', 'Sari'),
    result('benar', 'Orang lain'),
    result('benar'),
  ];
  expect(scoreboard(results, ['Budi', 'Tono', 'Sari'])).toEqual([
    { player: 'Sari', tally: { benar: 2, lewat: 0, waktuAbis: 0 } },
    { player: 'Budi', tally: { benar: 0, lewat: 1, waktuAbis: 0 } },
    { player: 'Tono', tally: { benar: 0, lewat: 0, waktuAbis: 0 } },
  ]);
});
it('keeps the given order on ties', () => {
  const results = [result('benar', 'Sari'), result('benar', 'Budi'), result('benar', 'Tono'), result('benar', 'Tono')];
  expect(scoreboard(results, ['Budi', 'Sari', 'Tono']).map((row) => row.player)).toEqual(['Tono', 'Budi', 'Sari']);
});
