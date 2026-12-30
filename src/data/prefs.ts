import { sanitizePlayers } from '../core/session/players';
import { sanitizeSettings, type Settings } from '../core/settings';
import { kvGet, kvSet } from './kv';

export const KEYS = {
  settings: 'jidatan.settings',
  decks: 'jidatan.decks',
  lastGame: 'hub.lastGame',
  players: 'jidatan.players',
  nudge: 'hub.installNudge',
} as const;

export async function loadSettings(): Promise<Settings> {
  return sanitizeSettings(await kvGet(KEYS.settings));
}

export function saveSettings(settings: Settings): Promise<boolean> {
  // A plain copy: IndexedDB cannot clone the reactive proxy a caller may hand in.
  return kvSet(KEYS.settings, sanitizeSettings(settings));
}

export async function loadDeckIds(): Promise<string[]> {
  const stored = await kvGet(KEYS.decks);
  if (!Array.isArray(stored)) return [];
  return [...new Set(stored.filter((id): id is string => typeof id === 'string'))];
}

export function saveDeckIds(ids: readonly string[]): Promise<boolean> {
  return kvSet(KEYS.decks, [...ids]);
}

export async function loadLastGame(): Promise<string | null> {
  const stored = await kvGet(KEYS.lastGame);
  return typeof stored === 'string' && stored !== '' ? stored : null;
}

export function saveLastGame(slug: string): Promise<boolean> {
  return kvSet(KEYS.lastGame, slug);
}

export async function loadPlayers(): Promise<string[]> {
  return sanitizePlayers(await kvGet(KEYS.players));
}

export function savePlayers(players: readonly string[]): Promise<boolean> {
  // The cleaned list is a new array: IndexedDB cannot clone the reactive proxy a caller may hand in.
  return kvSet(KEYS.players, sanitizePlayers(players));
}

export async function loadNudgeSeen(): Promise<boolean> {
  return (await kvGet(KEYS.nudge)) === true;
}

export function saveNudgeSeen(): Promise<boolean> {
  return kvSet(KEYS.nudge, true);
}
