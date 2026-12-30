// @vitest-environment node
// idb reads the IDB* classes from globals; each test swaps in an empty factory on top of them.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '../core/settings';

let prefs: typeof import('./prefs');
let kv: typeof import('./kv');

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.resetModules();
  prefs = await import('./prefs');
  kv = await import('./kv');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const custom: Settings = {
  ...DEFAULT_SETTINGS,
  secondsPerCard: null,
  jawaban: true,
  sensitivity: 'mati',
  tiltMeans: 'dongak-benar',
  sound: false,
};

describe('settings', () => {
  it('gives the defaults when nothing is stored', async () => {
    expect(await prefs.loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('cleans up stored junk', async () => {
    await kv.kvSet(prefs.KEYS.settings, 'x');
    expect(await prefs.loadSettings()).toEqual(DEFAULT_SETTINGS);
    await kv.kvSet(prefs.KEYS.settings, { secondsPerCard: 7, sound: false });
    expect(await prefs.loadSettings()).toEqual({ ...DEFAULT_SETTINGS, sound: false });
  });

  it('round-trips', async () => {
    expect(await prefs.saveSettings(custom)).toBe(true);
    expect(await prefs.loadSettings()).toEqual(custom);
  });

  it('saves a proxied object', async () => {
    expect(await prefs.saveSettings(new Proxy({ ...DEFAULT_SETTINGS }, {}))).toBe(true);
  });
});

describe('deck ids', () => {
  it('gives an empty list when the stored value is not an array', async () => {
    await kv.kvSet(prefs.KEYS.decks, 'a');
    expect(await prefs.loadDeckIds()).toEqual([]);
  });

  it('keeps only the strings, once each', async () => {
    await kv.kvSet(prefs.KEYS.decks, [1, 'x', 'x', null, 'y']);
    expect(await prefs.loadDeckIds()).toEqual(['x', 'y']);
  });

  it('round-trips a proxied array', async () => {
    expect(await prefs.saveDeckIds(new Proxy(['x', 'y'], {}))).toBe(true);
    expect(await prefs.loadDeckIds()).toEqual(['x', 'y']);
  });
});

describe('last game', () => {
  it('is null when nothing usable is stored', async () => {
    expect(await prefs.loadLastGame()).toBeNull();
    for (const junk of [7, '']) {
      await kv.kvSet(prefs.KEYS.lastGame, junk);
      expect(await prefs.loadLastGame()).toBeNull();
    }
  });

  it('round-trips', async () => {
    expect(await prefs.saveLastGame('jidatan')).toBe(true);
    expect(await prefs.loadLastGame()).toBe('jidatan');
  });
});

describe('players', () => {
  it('round-trips without repeats', async () => {
    expect(await prefs.savePlayers(['Ani', 'ani', 'Budi'])).toBe(true);
    expect(await prefs.loadPlayers()).toEqual(['Ani', 'Budi']);
    expect(await kv.kvGet(prefs.KEYS.players)).toEqual(['Ani', 'Budi']);
  });

  it('is empty when junk is stored', async () => {
    await kv.kvSet(prefs.KEYS.players, 'Ani');
    expect(await prefs.loadPlayers()).toEqual([]);
  });
});

describe('install nudge', () => {
  it('is unseen until it is saved as seen', async () => {
    expect(await prefs.loadNudgeSeen()).toBe(false);
    expect(await prefs.saveNudgeSeen()).toBe(true);
    expect(await prefs.loadNudgeSeen()).toBe(true);
  });

  it('counts only a stored true', async () => {
    await kv.kvSet(prefs.KEYS.nudge, 'true');
    expect(await prefs.loadNudgeSeen()).toBe(false);
  });
});

describe('without storage', () => {
  it('loads the defaults and reports every save as failed', async () => {
    vi.stubGlobal('indexedDB', undefined);
    expect(await prefs.loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(await prefs.loadDeckIds()).toEqual([]);
    expect(await prefs.loadLastGame()).toBeNull();
    expect(await prefs.saveSettings(custom)).toBe(false);
    expect(await prefs.saveDeckIds(['x'])).toBe(false);
    expect(await prefs.saveLastGame('jidatan')).toBe(false);
    expect(await prefs.loadPlayers()).toEqual([]);
    expect(await prefs.loadNudgeSeen()).toBe(false);
    expect(await prefs.savePlayers(['Ani'])).toBe(false);
    expect(await prefs.saveNudgeSeen()).toBe(false);
  });
});
