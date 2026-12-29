import type { PileCard } from '../deck/types';

export type Outcome = 'benar' | 'lewat' | 'waktu-abis';

export interface Result {
  card: PileCard;
  outcome: Outcome;
  player: string | null;
}

export interface Tally {
  benar: number;
  lewat: number;
  waktuAbis: number;
}

export function tally(results: readonly Result[]): Tally {
  const count = (outcome: Outcome): number => results.filter((result) => result.outcome === outcome).length;
  return { benar: count('benar'), lewat: count('lewat'), waktuAbis: count('waktu-abis') };
}

// Most benar first; the sort is stable, so ties keep the order of `players`.
export function scoreboard(results: readonly Result[], players: readonly string[]): { player: string; tally: Tally }[] {
  return players
    .map((player) => ({ player, tally: tally(results.filter((result) => result.player === player)) }))
    .sort((a, b) => b.tally.benar - a.tally.benar);
}
