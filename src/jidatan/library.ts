// The player's own decks in memory, and their saving. A change shows at once and is written behind it;
// storage arrives through `DeckStore`.
import { newestFirst } from '../core/deck/order';
import type { Deck } from '../core/deck/types';

export interface StoredDecks {
  decks: Deck[];
  complete: boolean; // storage answered
  spared: string[]; // what can be the id of a picture on a deck or card that is stored but not in `decks`
}

export interface DeckStore {
  load(): Promise<StoredDecks>;
  save(deck: Deck): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  keep(): Promise<boolean>;
}

export interface LibraryState {
  readonly decks: readonly Deck[]; // own decks, newest made first
  readonly failed: boolean; // a change to one of them, or the removal of one, is not stored
}

export interface Library {
  state(): LibraryState;
  /** Adds the stored decks. Resolves the `spared` of the store, or null when storage failed. */
  load(): Promise<string[] | null>;
  put(deck: Deck): Promise<boolean>; // add or replace by id
  remove(id: string): Promise<boolean>;
}

export function createLibrary(store: DeckStore, onChange: (state: LibraryState) => void): Library {
  let state: LibraryState = { decks: [], failed: false };
  const removed = new Set<string>(); // ids a later load must not bring back
  const unsaved = new Set<string>(); // ids whose latest write failed
  let writes: Promise<unknown> = Promise.resolve(); // the last write in line
  let asked = false; // to keep the storage

  function publish(change: Partial<LibraryState>): void {
    state = { ...state, ...change };
    onChange(state);
  }

  async function attempt(id: string, run: () => Promise<boolean>): Promise<boolean> {
    const ok = await run().catch(() => false);
    if (ok) unsaved.delete(id);
    else unsaved.add(id);
    const failed = unsaved.size > 0;
    if (state.failed !== failed) publish({ failed });
    return ok;
  }

  // Storage takes writes again, so what it has missed is brought up to date, each deck once.
  async function catchUp(): Promise<void> {
    for (const id of [...unsaved]) {
      const held = state.decks.find((deck) => deck.id === id);
      await attempt(id, () => (held ? store.save(held) : store.remove(id)));
    }
  }

  // One after another, so the store gets them in the order they were made.
  function write(id: string, run: () => Promise<boolean>): Promise<boolean> {
    const written = writes.then(() => attempt(id, run));
    writes = written.then((ok) => {
      if (!ok) return;
      if (!asked) {
        asked = true;
        void store.keep().catch(() => {});
      }
      return catchUp();
    });
    return written;
  }

  return {
    state: () => state,

    async load() {
      const failed: StoredDecks = { decks: [], complete: false, spared: [] };
      const { decks, complete, spared } = await store.load().catch(() => failed);
      const held = new Set(state.decks.map((deck) => deck.id));
      const added = decks.filter((deck) => !held.has(deck.id) && !removed.has(deck.id));
      if (added.length > 0) publish({ decks: [...state.decks, ...added].sort(newestFirst) });
      return complete ? spared : null;
    },

    async put(deck) {
      // Nothing to write: the answer is how the writes already in line turn out.
      if (state.decks.includes(deck)) {
        await writes;
        return !unsaved.has(deck.id);
      }
      const others = state.decks.filter((other) => other.id !== deck.id);
      publish({ decks: [...others, deck].sort(newestFirst) });
      return write(deck.id, () => store.save(deck));
    },

    remove(id) {
      removed.add(id);
      const others = state.decks.filter((deck) => deck.id !== id);
      if (others.length < state.decks.length) publish({ decks: others });
      return write(id, () => store.remove(id));
    },
  };
}
