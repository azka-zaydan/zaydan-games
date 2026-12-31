// @vitest-environment node
// idb reads the IDB* classes from globals; each test swaps in an empty factory on top of them.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB_NAME, DB_VERSION } from './db';

let kv: typeof import('./kv');

async function load() {
  vi.resetModules();
  return import('./kv');
}

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  kv = await load();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const broken = [
  ['missing', undefined],
  [
    'refusing to open',
    {
      open() {
        throw new Error('denied');
      },
    },
  ],
] as const;

describe('kv', () => {
  it('resolves undefined for a key that was never written', async () => {
    expect(await kv.kvGet('a')).toBeUndefined();
  });

  it('reads back what was written', async () => {
    expect(await kv.kvSet('a', { n: 1 })).toBe(true);
    expect(await kv.kvGet('a')).toEqual({ n: 1 });
  });

  it('replaces the value on a second write', async () => {
    await kv.kvSet('a', { n: 1 });
    await kv.kvSet('a', { n: 2 });
    expect(await kv.kvGet('a')).toEqual({ n: 2 });
  });

  it('keeps the value across a fresh load of the module', async () => {
    await kv.kvSet('a', { n: 1 });
    const again = await load();
    expect(await again.kvGet('a')).toEqual({ n: 1 });
  });

  it.each(broken)('falls back when indexedDB is %s', async (_, storage) => {
    vi.stubGlobal('indexedDB', storage);
    expect(await kv.kvGet('a')).toBeUndefined();
    expect(await kv.kvSet('a', 1)).toBe(false);
  });

  it.each(broken)('tries to open again after indexedDB was %s', async (_, storage) => {
    const working = indexedDB;
    vi.stubGlobal('indexedDB', storage);
    await kv.kvGet('a');
    vi.stubGlobal('indexedDB', working);
    expect(await kv.kvSet('a', 1)).toBe(true);
    expect(await kv.kvGet('a')).toBe(1);
  });

  it('resolves false for a value that cannot be stored, and keeps working', async () => {
    expect(await kv.kvSet('a', () => 1)).toBe(false);
    expect(await kv.kvSet('a', 1)).toBe(true);
    expect(await kv.kvGet('a')).toBe(1);
  });

  it('opens again after a transaction fails', async () => {
    const open = vi.spyOn(indexedDB, 'open');
    await kv.kvSet('a', 1);
    await kv.kvSet('a', () => 1);
    await kv.kvGet('a');
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('reuses one connection', async () => {
    const open = vi.spyOn(indexedDB, 'open');
    await Promise.all([kv.kvSet('a', 1), kv.kvGet('a')]);
    await kv.kvGet('a');
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('does not block a later version from upgrading', async () => {
    await kv.kvSet('a', 1);
    const blocked = vi.fn();
    const newer = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION + 1);
      request.onblocked = blocked;
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    expect(blocked).not.toHaveBeenCalled();
    newer.close();
    expect(await kv.kvGet('a')).toBeUndefined();
    expect(await kv.kvSet('a', 2)).toBe(false);
  });
});
