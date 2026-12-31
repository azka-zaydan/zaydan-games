import { describe, expect, it, vi } from 'vitest';
import type { Deck } from '../core/deck/types';
import { createLibrary, type DeckStore, type LibraryState, type StoredDecks } from './library';

const deck = (id: string, createdAt = 0, name = id): Deck => ({
  id,
  name,
  style: 'jelasin',
  createdAt,
  updatedAt: createdAt,
  cards: [],
});

/** A store whose answers are given by the test, one call at a time. */
function fakeStore() {
  const calls: string[] = [];
  const writes: ((ok: boolean) => void)[] = [];
  const rejects: (() => void)[] = [];
  let loaded: (stored: StoredDecks) => void = () => {};

  function write(call: string): Promise<boolean> {
    calls.push(call);
    return new Promise((resolve, reject) => {
      writes.push(resolve);
      rejects.push(() => reject(new Error('broken')));
    });
  }

  const store: DeckStore = {
    load: () =>
      new Promise((resolve) => {
        loaded = resolve;
      }),
    save: (saved) => write(`save:${saved.id}:${saved.name}`),
    remove: (id) => write(`remove:${id}`),
    keep: () => {
      calls.push('keep');
      return Promise.resolve(false);
    },
  };

  // Writes are queued, so the next one reaches the store only some ticks after the last answer.
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  return {
    store,
    calls,
    async answer(ok = true) {
      await settle();
      writes.shift()?.(ok);
      rejects.shift();
      await settle();
    },
    async reject() {
      await settle();
      writes.shift();
      rejects.shift()?.();
      await settle();
    },
    async stored(...decks: Deck[]) {
      loaded({ decks, complete: true, spared: [] });
      await settle();
    },
    async storedInPart(spared: string[], ...decks: Deck[]) {
      loaded({ decks, complete: true, spared });
      await settle();
    },
    settle,
  };
}

function setUp() {
  const fake = fakeStore();
  const onChange = vi.fn<(state: LibraryState) => void>();
  const library = createLibrary(fake.store, onChange);
  const ids = () => library.state().decks.map((held) => held.id);
  return { ...fake, library, onChange, ids };
}

describe('createLibrary', () => {
  it('starts empty, with nothing failed and nothing reported', () => {
    const { library, onChange, calls } = setUp();

    expect(library.state()).toEqual({ decks: [], failed: false });
    expect(library.state()).toBe(library.state());
    expect(onChange).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('shows a put deck before the save answers', async () => {
    const { library, onChange, ids, answer } = setUp();

    const saved = library.put(deck('a'));

    expect(ids()).toEqual(['a']);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(library.state());
    await answer();
    expect(await saved).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('replaces a deck with the same id', async () => {
    const { library, answer, calls } = setUp();

    void library.put(deck('a', 0, 'lama'));
    void library.put(deck('a', 0, 'baru'));

    expect(library.state().decks).toEqual([deck('a', 0, 'baru')]);
    await answer();
    await answer();
    expect(calls).toEqual(['save:a:lama', 'keep', 'save:a:baru']);
  });

  it('neither changes nor writes for the very deck it already holds', async () => {
    const { library, onChange, answer, calls } = setUp();
    const held = deck('a');
    void library.put(held);
    await answer();
    const state = library.state();

    expect(await library.put(held)).toBe(true);
    expect(library.state()).toBe(state);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['save:a:a', 'keep']);
  });

  it('answers false for a held deck whose write failed', async () => {
    const { library, answer } = setUp();
    const held = deck('a');
    void library.put(held);
    const again = library.put(held);
    await answer(false);

    expect(await again).toBe(false);
  });

  it('says a write failed until that deck is stored after all', async () => {
    const { library, onChange, answer } = setUp();

    const first = library.put(deck('a'));
    await answer(false);

    expect(await first).toBe(false);
    expect(library.state().failed).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith(library.state());

    const second = library.put(deck('b'));
    expect(library.state().failed).toBe(true);
    await answer(true);

    expect(await second).toBe(true);
    // The first deck is still not stored: it is written again, and that has not been answered.
    expect(library.state().failed).toBe(true);
    await answer(true);

    expect(library.state().failed).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(4);
    expect(onChange).toHaveBeenLastCalledWith(library.state());
  });

  it('counts a rejected write as a failed one and carries on', async () => {
    const { library, reject, answer, calls } = setUp();

    const first = library.put(deck('a'));
    const second = library.put(deck('b'));
    await reject();

    expect(await first).toBe(false);
    expect(library.state().failed).toBe(true);
    await answer();
    expect(await second).toBe(true);
    expect(calls).toEqual(['save:a:a', 'save:b:b', 'keep', 'save:a:a']);
  });

  it('writes every deck that failed again after a success, in order and as it is by then', async () => {
    const { library, answer, calls } = setUp();
    void library.put(deck('a', 0, 'lama'));
    void library.put(deck('b'));
    void library.remove('c');
    void library.put(deck('a', 0, 'baru'));
    for (let n = 0; n < 4; n++) await answer(false);
    calls.length = 0;

    void library.put(deck('d'));
    for (let n = 0; n < 4; n++) await answer();

    expect(calls).toEqual(['save:d:d', 'keep', 'save:a:baru', 'save:b:b', 'remove:c']);
    expect(library.state().failed).toBe(false);
  });

  it('removes a deck that is gone by the time its failed save is tried again', async () => {
    const { library, answer, calls } = setUp();
    void library.put(deck('a'));
    await answer(false);
    void library.remove('a');
    await answer(false);
    calls.length = 0;

    void library.put(deck('b'));
    await answer();
    await answer();

    expect(calls).toEqual(['save:b:b', 'keep', 'remove:a']);
    expect(library.state().failed).toBe(false);
  });

  it('tries a failed deck once per success', async () => {
    const { library, answer, calls } = setUp();
    void library.put(deck('a'));
    void library.put(deck('b'));
    await answer(false);
    await answer(false);
    calls.length = 0;

    void library.put(deck('c'));
    await answer(); // `c`
    await answer(false); // `a` again
    await answer(); // `b` again
    await answer(); // nothing is left to answer
    expect(calls).toEqual(['save:c:c', 'keep', 'save:a:a', 'save:b:b']);
    expect(library.state().failed).toBe(true);

    void library.put(deck('d'));
    await answer();
    await answer();
    expect(calls.slice(4)).toEqual(['save:d:d', 'save:a:a']);
    expect(library.state().failed).toBe(false);
  });

  it('writes nothing again after a write that fails', async () => {
    const { library, answer, calls } = setUp();
    void library.put(deck('a'));
    void library.put(deck('b'));
    await answer(false);
    await answer(false);

    expect(calls).toEqual(['save:a:a', 'save:b:b']);
    expect(library.state().failed).toBe(true);
  });

  it('answers for a held deck by that deck alone', async () => {
    const { library, answer, calls } = setUp();
    const good = deck('a');
    const bad = deck('b');
    void library.put(good);
    await answer();
    void library.put(bad);
    await answer(false);
    calls.length = 0;

    expect(await library.put(good)).toBe(true);
    expect(await library.put(bad)).toBe(false);
    expect(calls).toEqual([]);
  });

  it('writes in the order the changes were made, one at a time', async () => {
    const { library, answer, settle, calls } = setUp();

    void library.put(deck('a'));
    void library.put(deck('b'));
    void library.remove('a');
    await settle();

    expect(calls).toEqual(['save:a:a']);
    await answer(false);
    expect(calls).toEqual(['save:a:a', 'save:b:b']);
    await answer(false);
    expect(calls).toEqual(['save:a:a', 'save:b:b', 'remove:a']);
  });

  it('asks to keep the storage once, after the first write that succeeds', async () => {
    const { library, answer, calls } = setUp();

    void library.put(deck('a'));
    await answer(false);
    expect(calls).not.toContain('keep');

    void library.put(deck('b'));
    await answer();
    await answer(); // `a`, written again
    void library.put(deck('c'));
    await answer();

    expect(calls).toContain('save:c:c');
    expect(calls.filter((call) => call === 'keep')).toHaveLength(1);
    expect(calls.indexOf('keep')).toBe(calls.indexOf('save:b:b') + 1);
  });

  it('takes a removed deck out before the store answers', async () => {
    const { library, onChange, ids, answer, calls } = setUp();
    void library.put(deck('a'));
    await answer();

    const removed = library.remove('a');

    expect(ids()).toEqual([]);
    expect(onChange).toHaveBeenLastCalledWith(library.state());
    await answer();
    expect(await removed).toBe(true);
    expect(calls).toContain('remove:a');
  });

  it('keeps the same state when the removed deck is not held, and still tells the store', async () => {
    const { library, onChange, answer, calls } = setUp();
    const state = library.state();

    void library.remove('a');
    await answer();

    expect(library.state()).toBe(state);
    expect(onChange).not.toHaveBeenCalled();
    expect(calls).toContain('remove:a');
  });

  it('adds the stored decks on load', async () => {
    const { library, onChange, ids, stored } = setUp();

    const loading = library.load();
    await stored(deck('b', 2), deck('a', 1));
    await loading;

    expect(ids()).toEqual(['b', 'a']);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(library.state());
  });

  it('keeps its own version of a deck that storage also holds', async () => {
    const { library, stored } = setUp();

    const loading = library.load();
    void library.put(deck('a', 1, 'baru'));
    await stored(deck('a', 1, 'lama'));
    await loading;

    expect(library.state().decks).toEqual([deck('a', 1, 'baru')]);
  });

  it('does not bring back a deck removed before the load answered', async () => {
    const { library, ids, stored } = setUp();

    const loading = library.load();
    void library.remove('a');
    await stored(deck('a'), deck('b'));
    await loading;

    expect(ids()).toEqual(['b']);
  });

  it('keeps the same state when a load brings nothing new', async () => {
    const { library, onChange, stored } = setUp();
    void library.put(deck('a'));
    const state = library.state();

    const loading = library.load();
    await stored(deck('a'));
    await loading;

    expect(library.state()).toBe(state);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('says which pictures the load could not place', async () => {
    const whole = setUp();
    const loading = whole.library.load();
    await whole.stored(deck('a'));
    expect(await loading).toEqual([]);

    const part = setUp();
    const loadingPart = part.library.load();
    await part.storedInPart(['m'], deck('a'));
    expect(await loadingPart).toEqual(['m']);
    expect(part.ids()).toEqual(['a']);
  });

  it('knows of no pictures when storage failed', async () => {
    const { store } = fakeStore();
    const library = createLibrary(
      { ...store, load: () => Promise.resolve({ decks: [], complete: false, spared: [] }) },
      () => {},
    );
    await expect(library.load()).resolves.toBeNull();
  });

  it('survives a load that rejects', async () => {
    const onChange = vi.fn<(state: LibraryState) => void>();
    const library = createLibrary(
      { ...fakeStore().store, load: () => Promise.reject(new Error('broken')) },
      onChange,
    );

    await expect(library.load()).resolves.toBeNull();
    expect(library.state()).toEqual({ decks: [], failed: false });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('orders decks newest made first, then by id', async () => {
    const { library, ids, stored } = setUp();
    void library.put(deck('b', 1));
    void library.put(deck('d', 3));

    const loading = library.load();
    await stored(deck('c', 2), deck('a', 1));
    await loading;

    expect(ids()).toEqual(['d', 'c', 'a', 'b']);
  });
});
