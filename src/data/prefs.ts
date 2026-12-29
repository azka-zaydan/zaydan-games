import { sanitizeSettings, type Settings } from '../core/settings';
import { kvGet, kvSet } from './kv';

export const KEYS = {
  settings: 'jidatan.settings',
  decks: 'jidatan.decks',
  lastGame: 'hub.lastGame',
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
