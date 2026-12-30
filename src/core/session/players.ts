import { checkPlayerName, textKey } from '../deck/validate';

export const PLAYERS_MIN = 2;
export const PLAYERS_MAX = 12;

export type PlayerError = 'empty' | 'too-long' | 'taken' | 'full';
export type PlayersEdit = { ok: true; players: string[] } | { ok: false; reason: PlayerError };

export function addPlayer(players: readonly string[], raw: string): PlayersEdit {
  if (players.length >= PLAYERS_MAX) return { ok: false, reason: 'full' };
  const check = checkPlayerName(raw);
  if (!check.ok) return check;
  const key = textKey(check.text);
  if (players.some((player) => textKey(player) === key)) return { ok: false, reason: 'taken' };
  return { ok: true, players: [...players, check.text] };
}

export function removePlayer(players: readonly string[], name: string): string[] {
  // Nothing to remove gives the very same array, so a caller can tell that nothing changed.
  return players.includes(name) ? players.filter((player) => player !== name) : (players as string[]);
}

export function enoughPlayers(players: readonly string[]): boolean {
  return players.length >= PLAYERS_MIN && players.length <= PLAYERS_MAX;
}

/** The usable part of what storage gave back. */
export function sanitizePlayers(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  let players: string[] = [];
  for (const name of value as unknown[]) {
    if (typeof name !== 'string') continue;
    const edit = addPlayer(players, name);
    if (edit.ok) players = edit.players;
  }
  return players;
}
