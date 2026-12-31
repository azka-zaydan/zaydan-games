// @vitest-environment node
// idb reads the IDB* classes from globals; each test swaps in an empty factory on top of them.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Deck } from '../core/deck/types';

let db: typeof import('./db');
let decks: typeof import('./decks');

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.resetModules();
  db = await import('./db');
  decks = await import('./decks');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function make(id: string, createdAt: number, name = 'hewan'): Deck {
  return {
    id,
    name,
    style: 'peragain',
    createdAt,
    updatedAt: createdAt,
    cards: [{ id: 'card:1', text: 'kucing', author: 'Ani' }],
  };
}

/** Writes a record as it is, past every check. */
function putRaw(record: unknown): Promise<boolean> {
  return db.attempt(async (open) => {
    await open.put(db.STORES.decks, record);
    return true;
  }, false);
}

/** The decks of a load that is expected to be complete. */
async function loadAll(): Promise<Deck[]> {
  const stored = await decks.loadDecks();
  expect(stored.complete).toBe(true);
  return stored.decks;
}

describe('decks', () => {
  it('gives a saved deck back', async () => {
    const deck = make('deck:a', 1);
    expect(await decks.saveDeck(deck)).toBe(true);
    expect(await loadAll()).toEqual([deck]);
  });

  it('lists the newest made first, ties by id', async () => {
    for (const deck of [make('deck:c', 1), make('deck:b', 2), make('deck:a', 1)]) await decks.saveDeck(deck);
    expect((await loadAll()).map((deck) => deck.id)).toEqual(['deck:b', 'deck:a', 'deck:c']);
  });

  it('replaces a deck saved again under the same id', async () => {
    await decks.saveDeck(make('deck:a', 1));
    await decks.saveDeck(make('deck:a', 1, 'buah'));
    expect(await loadAll()).toEqual([make('deck:a', 1, 'buah')]);
  });

  it('refuses what is not a deck, without touching storage', async () => {
    const open = vi.spyOn(indexedDB, 'open');
    expect(await decks.saveDeck({} as Deck)).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('saves a proxied deck as a plain object', async () => {
    const deck = make('deck:a', 1);
    const proxied = new Proxy({ ...deck, cards: new Proxy(deck.cards, {}) }, {});
    expect(await decks.saveDeck(proxied)).toBe(true);
    const [loaded] = await loadAll();
    expect(Object.getPrototypeOf(loaded)).toBe(Object.prototype);
    expect(loaded).toEqual(deck);
  });

  it('leaves a junk record out of the list, and names what its pictures could be', async () => {
    await decks.saveDeck(make('deck:a', 1));
    expect(await putRaw({ id: 'deck:x', name: '', cards: [{ media: { kind: 'photo', mediaId: 'm' } }, 7, null] })).toBe(true);
    const stored = await decks.loadDecks();
    expect(stored.decks.map((deck) => deck.id)).toEqual(['deck:a']);
    expect(stored.complete).toBe(true);
    expect(stored.spared).toContain('m');
  });

  const photo = (mediaId: string) => ({ kind: 'photo' as const, mediaId });

  it('calls a load complete when the pictures on its cards came through', async () => {
    const pictured: Deck = {
      ...make('deck:a', 1),
      cards: [
        { id: 'card:1', text: 'kucing', media: photo('m') },
        { id: 'card:2', text: 'anjing' },
      ],
    };
    await decks.saveDeck(pictured);
    expect(await decks.loadDecks()).toEqual({ decks: [pictured], complete: true, spared: [] });
  });

  it.each([
    ['a card', { id: 'card:2', text: '', media: photo('m') }, 1],
    ['the picture of a card', { id: 'card:2', text: 'anjing', media: { ...photo('m'), crop: 1 } }, 2],
  ])('names the picture of a load that dropped %s', async (_, card, left) => {
    const deck = make('deck:a', 1);
    expect(await putRaw({ ...deck, cards: [...deck.cards, card] })).toBe(true);
    const stored = await decks.loadDecks();
    expect(stored.decks.map(({ id, cards }) => [id, cards.length])).toEqual([['deck:a', left]]);
    expect(stored.complete).toBe(true);
    expect(stored.spared).toContain('m');
  });

  it('calls an empty storage complete', async () => {
    expect(await decks.loadDecks()).toEqual({ decks: [], complete: true, spared: [] });
  });

  it('does not call a load complete when the database fails to open', async () => {
    await decks.saveDeck(make('deck:a', 1));
    vi.resetModules();
    decks = await import('./decks');
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new Error('broken');
    });
    expect(await decks.loadDecks()).toEqual({ decks: [], complete: false, spared: [] });
  });

  it('deletes a deck, and deleting it again succeeds', async () => {
    await decks.saveDeck(make('deck:a', 1));
    await decks.saveDeck(make('deck:b', 2));
    expect(await decks.deleteDeck('deck:a')).toBe(true);
    expect((await loadAll()).map((deck) => deck.id)).toEqual(['deck:b']);
    expect(await decks.deleteDeck('deck:a')).toBe(true);
  });

  it('falls back without storage', async () => {
    vi.stubGlobal('indexedDB', undefined);
    expect(await decks.loadDecks()).toEqual({ decks: [], complete: false, spared: [] });
    expect(await decks.saveDeck(make('deck:a', 1))).toBe(false);
    expect(await decks.deleteDeck('deck:a')).toBe(false);
  });
});
