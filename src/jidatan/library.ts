// The player's own decks in memory, and their saving. A change shows at once and is written behind it;
// storage arrives through `DeckStore`.
import type { Deck } from '../core/deck/types';

export interface DeckStore {
  load(): Promise<Deck[]>;
  save(deck: Deck): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  keep(): Promise<boolean>;
}

export interface LibraryState {
  readonly decks: readonly Deck[]; // own decks, newest made first
  readonly failed: boolean; // the latest write did not reach storage
}

export interface Library {
  state(): LibraryState;
  load(): Promise<void>;
  put(deck: Deck): Promise<boolean>; // add or replace by id
  remove(id: string): Promise<boolean>;
}

const newestFirst = (a: Deck, b: Deck) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1);

export function createLibrary(store: DeckStore, onChange: (state: LibraryState) => void): Library {
  let state: LibraryState = { decks: [], failed: false };
  const removed = new Set<string>(); // ids a later load must not bring back
  let writes: Promise<unknown> = Promise.resolve(); // the last write in line
  let asked = false; // to keep the storage

  function publish(change: Partial<LibraryState>): void {
    state = { ...state, ...change };
    onChange(state);
  }

  // One after another, so the store gets them in the order they were made.
  function write(run: () => Promise<boolean>): Promise<boolean> {
    const written = writes.then(async () => {
      const ok = await run().catch(() => false);
      if (state.failed === ok) publish({ failed: !ok });
      if (ok && !asked) {
        asked = true;
        void store.keep().catch(() => {});
      }
      return ok;
    });
    writes = written;
    return written;
  }

  return {
    state: () => state,

    async load() {
      const stored = await store.load().catch((): Deck[] => []);
      const held = new Set(state.decks.map((deck) => deck.id));
      const added = stored.filter((deck) => !held.has(deck.id) && !removed.has(deck.id));
      if (added.length > 0) publish({ decks: [...state.decks, ...added].sort(newestFirst) });
    },

    async put(deck) {
      // Nothing to write: the answer is how the writes already in line turn out.
      if (state.decks.includes(deck)) {
        await writes;
        return !state.failed;
      }
      removed.delete(deck.id);
      const others = state.decks.filter((other) => other.id !== deck.id);
      publish({ decks: [...others, deck].sort(newestFirst) });
      return write(() => store.save(deck));
    },

    remove(id) {
      removed.add(id);
      const others = state.decks.filter((deck) => deck.id !== id);
      if (others.length < state.decks.length) publish({ decks: others });
      return write(() => store.remove(id));
    },
  };
}
