// The cards the players write for each other: from the last card written, over storing and playing them, to keeping
// them as a deck. They are stored as the last round, which the next one overwrites, so what is in that place is
// copied, put back or left alone here. The decks, the picks and the clock arrive as arguments.
import { uniqueName } from '../core/deck/edit';
import { LAST_ROUND_ID, isLastRound, keptRound } from '../core/deck/round';
import type { Deck } from '../core/deck/types';
import { t } from '../i18n';
import type { Library } from './library';
import { dayName } from './names';

export interface WrittenRoundDeps {
  library: Pick<Library, 'state' | 'put' | 'remove'>;
  now: () => number;
  newId: () => string; // for an own deck
  isPicked: (id: string) => boolean;
  movePick: (from: string, to: string) => void; // ticks `to` in the place of `from`, if that is ticked
}

export interface WrittenRoundState {
  readonly keepable: boolean; // the session was started with written cards that the next round overwrites
  readonly keptName: string | null; // what those were saved as from the recap
  // The latest keep was not stored. Taking its copy out again succeeds, so the library no longer counts it as failed.
  readonly keepFailed: boolean;
}

export interface WrittenRound {
  state(): WrittenRoundState;
  /** The cards of the session about to start, once everyone has written theirs. */
  cards(): Deck | null;
  /** Everyone has written. The cards are there to be played at once; resolves whether they were stored. */
  store(deck: Deck): Promise<boolean>;
  /** Gives the writing up, and what it has stored. */
  callOff(): void;
  /** A session has started, with the written cards if there were any. */
  started(): void;
  /** Moves the last round to its own deck, where no later round reaches it. That deck's id, or null when it was not kept. */
  keep(): Promise<string | null>;
  /** The same for the round just played, whose new name is then in the state. */
  keepPlayed(): Promise<void>;
}

export function createWrittenRound(
  { library, now, newId, isPicked, movePick }: WrittenRoundDeps,
  onChange: (state: WrittenRoundState) => void,
): WrittenRound {
  let state: WrittenRoundState = { keepable: false, keptName: null, keepFailed: false };
  let cards: Deck | null = null;
  // The id `cards` were stored under; null while nothing of them is in storage.
  let storedId: string | null = null;
  // The stored round that `cards` took the place of without keeping it, for when writing is called off.
  let replaced: Deck | null = null;
  let calledOff = 0; // how often writing was called off, so that a save still waiting for a copy is dropped
  let apart = false; // the written cards could not go where the next round overwrites them
  let keeping = false; // a keep waits for its copy to be saved

  function publish(change: Partial<WrittenRoundState>): void {
    state = { ...state, ...change };
    onChange(state);
  }

  const lastRound = () => library.state().decks.find(isLastRound) ?? null;

  /** What a round is called in a deck of its own: the day it was written, and no name that another deck has. */
  function datedName(round: Deck): string {
    const others = library.state().decks.filter((deck) => !isLastRound(deck));
    return uniqueName(
      t('round.keptName', { date: dayName(round.createdAt) }),
      others.map((deck) => deck.name),
    );
  }

  /**
   * Saves a round as a deck of its own, ticked if the round was. That deck once it is stored; null when storage does
   * not take the copy, which is then taken out again.
   */
  async function copy(round: Deck): Promise<Deck | null> {
    const kept = keptRound(round, newId(), datedName(round), now());
    if (!(await library.put(kept))) {
      void library.remove(kept.id);
      return null;
    }
    publish({ keepFailed: false }); // of an earlier try, on this same round
    movePick(LAST_ROUND_ID, kept.id);
    return kept;
  }

  async function keep(): Promise<string | null> {
    const round = lastRound();
    if (keeping || round === null) return null;
    keeping = true;
    publish({ keepFailed: false });
    const kept = await copy(round);
    keeping = false;
    publish({ keepFailed: kept === null });
    // A round written in the meantime is in its place by now, and stays.
    if (kept !== null && library.state().decks.includes(round)) void library.remove(LAST_ROUND_ID);
    return kept?.id ?? null;
  }

  return {
    state: () => state,
    cards: () => cards,

    async store(deck) {
      const calls = calledOff;
      // Starting does not wait for storage, so the cards are there to be played at once.
      cards = deck;
      apart = false;
      let written = deck;
      const last = lastRound();
      // A ticked round was picked to be played, so it is kept before the new one overwrites it.
      if (last !== null) {
        if (!isPicked(last.id)) replaced = last;
        else {
          const kept = await copy(last);
          if (calls !== calledOff) return false;
          if (kept === null) {
            written = { ...deck, id: newId(), name: datedName(deck) };
            apart = true;
            publish({ keepable: false }); // also when the session has started by now
          }
        }
      }
      // Not when the session has started by now: there is no writing left to call off.
      if (cards === deck) storedId = written.id;
      return library.put(written);
    },

    callOff() {
      calledOff += 1;
      if (storedId !== null) void (replaced === null ? library.remove(storedId) : library.put(replaced));
      cards = null;
      storedId = null;
      replaced = null;
    },

    started() {
      const keepable = cards !== null && !apart;
      // Those cards took the place of a round that was not kept.
      publish({ keepable, keptName: null, keepFailed: state.keepFailed && !keepable });
      cards = null;
      storedId = null;
      replaced = null;
    },

    keep,

    async keepPlayed() {
      const id = await keep();
      if (id !== null) publish({ keptName: library.state().decks.find((deck) => deck.id === id)?.name ?? null });
    },
  };
}
