import { describe, expect, it, vi } from 'vitest';
import { LAST_ROUND_ID, swapPick } from '../core/deck/round';
import type { Deck } from '../core/deck/types';
import { dayName } from './names';
import { createWrittenRound, type WrittenRoundState } from './written-round';

const NOW = Date.UTC(2026, 0, 5, 12);
const DAY_ONE = Date.UTC(2026, 0, 1, 12);
const DAY_TWO = Date.UTC(2026, 0, 2, 12);
const KEPT = `main ${dayName(DAY_ONE)}`; // what the round of the first day is kept as
const KEPT_TWO = `main ${dayName(DAY_TWO)}`; // and that of the second

/** A round as the players hand it over. The text of its one card tells it from the others. */
const round = (text: string, createdAt = DAY_TWO): Deck => ({
  id: LAST_ROUND_ID,
  name: 'permainan terakhir',
  style: 'jelasin',
  createdAt,
  updatedAt: createdAt,
  cards: [{ id: text, text }],
});

/** A library whose saves are answered by the test, in the order they were made. A removal is done at once. */
function fakeLibrary(stored: readonly Deck[]) {
  let decks = stored;
  const calls: string[] = [];
  const saves: ((ok: boolean) => void)[] = [];
  const label = (deck: Deck) => `${deck.id}:${deck.cards.map((card) => card.text).join()}`;
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  return {
    library: {
      state: () => ({ decks, failed: false }),
      put(deck: Deck) {
        calls.push(`put ${label(deck)}`);
        decks = [...decks.filter((other) => other.id !== deck.id), deck];
        return new Promise<boolean>((resolve) => saves.push(resolve));
      },
      remove(id: string) {
        calls.push(`remove ${id}`);
        decks = decks.filter((deck) => deck.id !== id);
        return Promise.resolve(true);
      },
    },
    calls,
    held: () => decks.map(label),
    names: () => decks.map((deck) => deck.name),
    find: (id: string) => decks.find((deck) => deck.id === id),
    async answer(ok = true) {
      const save = saves.shift();
      if (!save) throw new Error('no save is waiting');
      save(ok);
      await settle();
    },
  };
}

function setUp({ stored = [], picked = [] }: { stored?: readonly Deck[]; picked?: readonly string[] } = {}) {
  const fake = fakeLibrary(stored);
  let picks = picked;
  let ids = 0;
  const onChange = vi.fn<(state: WrittenRoundState) => void>();
  const written = createWrittenRound(
    {
      library: fake.library,
      now: () => NOW,
      newId: () => `own:${++ids}`,
      isPicked: (id) => picks.includes(id),
      movePick(from, to) {
        picks = swapPick(picks, from, to);
      },
    },
    onChange,
  );
  const tick = (id: string) => {
    picks = [...picks, id];
  };
  return { ...fake, written, onChange, tick, picks: () => picks };
}

const ticked = (old: Deck) => setUp({ stored: [old], picked: ['preset:a', LAST_ROUND_ID] });

/** Writes a round, stores it and starts it. */
async function playNew(game: ReturnType<typeof setUp>, deck: Deck) {
  void game.written.store(deck);
  await game.answer();
  game.written.started();
}

const OLD = round('lama', DAY_ONE);
const OLD_HELD = `${LAST_ROUND_ID}:lama`;
const NEW_HELD = `${LAST_ROUND_ID}:baru`;

describe('before anything is written', () => {
  it('has no cards, nothing to keep and nothing failed, and says nothing', () => {
    const { written, onChange, calls } = setUp();

    expect(written.cards()).toBeNull();
    expect(written.state()).toEqual({ keepable: false, keptName: null, keepFailed: false });
    expect(onChange).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('calling off changes nothing in the library', () => {
    const { written, calls } = setUp({ stored: [OLD] });
    written.callOff();
    expect(calls).toEqual([]);
  });
});

describe('storing a round', () => {
  it('has its cards ready before the save answers', async () => {
    const { written, answer, held } = setUp();
    const deck = round('baru');

    const saved = written.store(deck);

    expect(written.cards()).toBe(deck);
    expect(held()).toEqual([NEW_HELD]);
    await answer();
    expect(await saved).toBe(true);
  });

  it('that is not saved says so, and can still be played', async () => {
    const { written, answer } = setUp();
    const deck = round('baru');

    const saved = written.store(deck);
    await answer(false);

    expect(await saved).toBe(false);
    expect(written.cards()).toBe(deck);
  });

  it('overwrites a round that is not ticked, without a copy', () => {
    const { written, calls } = setUp({ stored: [OLD] });
    void written.store(round('baru'));
    expect(calls).toEqual([`put ${NEW_HELD}`]);
  });

  it('copies a ticked round first, and leaves it in its place until the copy is stored', async () => {
    const { written, answer, held, find, picks } = ticked(OLD);
    const deck = round('baru');

    const saved = written.store(deck);

    expect(written.cards()).toBe(deck);
    expect(held()).toEqual([OLD_HELD, 'own:1:lama']);
    expect(picks()).toEqual(['preset:a', LAST_ROUND_ID]);
    await answer();
    expect(held()).toEqual(['own:1:lama', NEW_HELD]);
    expect(find('own:1')).toEqual({ ...OLD, id: 'own:1', name: KEPT, updatedAt: NOW });
    expect(picks()).toEqual(['preset:a', 'own:1']);
    await answer();
    expect(await saved).toBe(true);
  });

  it('gives a copy a name that no other own deck has', async () => {
    const other: Deck = { ...round('lain'), id: 'own:lain', name: KEPT };
    const { written, find } = setUp({ stored: [other, OLD], picked: [LAST_ROUND_ID] });
    void written.store(round('baru'));
    expect(find('own:1')?.name).toBe(`${KEPT} (2)`);
  });

  it('goes to a deck of its own when a ticked round cannot be copied, which stays and stays ticked', async () => {
    const { written, answer, held, calls, picks } = ticked(OLD);

    const saved = written.store(round('baru'));
    await answer(false);

    expect(calls).toEqual(['put own:1:lama', 'remove own:1', 'put own:2:baru']);
    expect(held()).toEqual([OLD_HELD, 'own:2:baru']);
    expect(picks()).toEqual(['preset:a', LAST_ROUND_ID]);
    await answer();
    expect(await saved).toBe(true);
  });

  it('is named by its day in a deck of its own, so that only one is called the last round', async () => {
    const { written, answer, names, find } = ticked(OLD);
    void written.store(round('baru'));
    await answer(false);
    await answer();
    expect(names()).toEqual(['permainan terakhir', KEPT_TWO]);
    written.started();

    // The old round is still ticked, and cannot be copied for the next one either.
    void written.store(round('lagi'));
    await answer(false);
    expect(find('own:4')?.cards[0].text).toBe('lagi');
    expect(names()).toEqual(['permainan terakhir', KEPT_TWO, `${KEPT_TWO} (2)`]);
  });

  it('overwrites a stored round that has not been loaded yet, unseen', () => {
    const { written, calls } = setUp({ picked: [LAST_ROUND_ID] });
    void written.store(round('baru'));
    expect(calls).toEqual([`put ${NEW_HELD}`]);
  });
});

describe('calling the writing off', () => {
  it('takes a round away again that was the first', async () => {
    const { written, answer, held } = setUp();
    void written.store(round('baru'));
    await answer();
    written.callOff();
    expect(held()).toEqual([]);
    expect(written.cards()).toBeNull();
  });

  it('takes a round away again whose save has not answered', () => {
    const { written, calls } = setUp();
    void written.store(round('baru'));
    written.callOff();
    expect(calls).toEqual([`put ${NEW_HELD}`, `remove ${LAST_ROUND_ID}`]);
  });

  it('takes a round away again whose save failed', async () => {
    const { written, answer, held } = setUp();
    void written.store(round('baru'));
    await answer(false);
    written.callOff();
    expect(held()).toEqual([]);
  });

  it('brings a round back that was overwritten without a copy', async () => {
    const { written, answer, find } = setUp({ stored: [OLD] });
    void written.store(round('baru'));
    await answer();
    written.callOff();
    expect(find(LAST_ROUND_ID)).toBe(OLD);
  });

  it('leaves the copy of a ticked round, and takes only the new one away', async () => {
    const { written, answer, held, picks } = ticked(OLD);
    void written.store(round('baru'));
    await answer();
    await answer();
    written.callOff();
    expect(held()).toEqual(['own:1:lama']);
    expect(picks()).toEqual(['preset:a', 'own:1']);
  });

  it('while the copy is on its way never stores the new round, and keeps the old one next to its copy', async () => {
    const { written, answer, held, calls } = ticked(OLD);
    const saved = written.store(round('baru'));
    written.callOff();
    expect(calls).toEqual(['put own:1:lama']);
    await answer();
    expect(await saved).toBe(false);
    expect(held()).toEqual([OLD_HELD, 'own:1:lama']);
  });

  it('while a copy that then fails is on its way leaves the old round alone', async () => {
    const { written, answer, held } = ticked(OLD);
    const saved = written.store(round('baru'));
    written.callOff();
    await answer(false);
    expect(await saved).toBe(false);
    expect(held()).toEqual([OLD_HELD]);
  });

  it('takes a round in a deck of its own away again, and leaves the one that could not be copied', async () => {
    const { written, answer, held } = ticked(OLD);
    void written.store(round('baru'));
    await answer(false);
    await answer();
    written.callOff();
    expect(held()).toEqual([OLD_HELD]);
  });

  it('forgets everything, so that a second one does nothing and the next round starts over', async () => {
    const { written, answer, calls, find } = setUp({ stored: [OLD] });
    void written.store(round('baru'));
    await answer();
    written.callOff();
    await answer();
    const before = calls.length;
    written.callOff();
    expect(calls).toHaveLength(before);

    void written.store(round('lagi'));
    written.callOff();
    expect(find(LAST_ROUND_ID)).toBe(OLD);
  });

  it('does nothing once the session has started', async () => {
    const game = setUp({ stored: [OLD] });
    await playNew(game, round('baru'));
    game.written.callOff();
    expect(game.held()).toEqual([NEW_HELD]);
  });
});

describe('a session that starts', () => {
  it('with written cards can keep them, and has none left for the next', async () => {
    const game = setUp();
    await playNew(game, round('baru'));
    expect(game.written.state()).toEqual({ keepable: true, keptName: null, keepFailed: false });
    expect(game.onChange).toHaveBeenLastCalledWith(game.written.state());
    expect(game.written.cards()).toBeNull();
  });

  it('without written cards has nothing to keep, also after one that had', async () => {
    const game = setUp();
    await playNew(game, round('baru'));
    game.written.started();
    expect(game.written.state().keepable).toBe(false);
  });

  it('with cards in a deck of their own has nothing to keep', async () => {
    const game = ticked(OLD);
    void game.written.store(round('baru'));
    await game.answer(false);
    game.written.started();
    expect(game.written.state().keepable).toBe(false);
  });

  it('while the copy is on its way has its cards stored after it', async () => {
    const { written, answer, held } = ticked(OLD);
    void written.store(round('baru'));
    written.started();
    await answer();
    expect(held()).toEqual(['own:1:lama', NEW_HELD]);
    expect(written.state().keepable).toBe(true);
  });

  it('while the copy is on its way has nothing to keep from when that fails', async () => {
    const { written, answer, held } = ticked(OLD);
    void written.store(round('baru'));
    written.started();
    expect(written.state().keepable).toBe(true);
    await answer(false);
    expect(held()).toEqual([OLD_HELD, 'own:2:baru']);
    expect(written.state().keepable).toBe(false);
  });
});

describe('keeping the round', () => {
  it('without one does nothing', async () => {
    const { written, calls, onChange } = setUp();
    expect(await written.keep()).toBeNull();
    expect(calls).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('moves it to a deck of its own once that is stored, and its tick with it', async () => {
    const { written, answer, held, find, picks } = ticked(OLD);
    const kept = written.keep();
    expect(held()).toEqual([OLD_HELD, 'own:1:lama']);
    await answer();
    expect(await kept).toBe('own:1');
    expect(held()).toEqual(['own:1:lama']);
    expect(find('own:1')?.name).toBe(KEPT);
    expect(picks()).toEqual(['preset:a', 'own:1']);
  });

  it('a second time while the first is on its way does nothing', async () => {
    const { written, answer, calls } = setUp({ stored: [OLD] });
    const first = written.keep();
    expect(await written.keep()).toBeNull();
    expect(calls).toEqual(['put own:1:lama']);
    await answer();
    expect(await first).toBe('own:1');
  });

  it('that is not stored leaves the round and its tick, and says so', async () => {
    const { written, answer, held, picks, onChange } = ticked(OLD);
    const kept = written.keep();
    await answer(false);
    expect(await kept).toBeNull();
    expect(held()).toEqual([OLD_HELD]);
    expect(picks()).toEqual(['preset:a', LAST_ROUND_ID]);
    expect(written.state().keepFailed).toBe(true);
    expect(onChange).toHaveBeenLastCalledWith(written.state());
  });

  it('leaves a round alone that was written in the meantime', async () => {
    const { written, answer, held } = setUp({ stored: [OLD] });
    const kept = written.keep();
    void written.store(round('baru'));
    await answer();
    expect(await kept).toBe('own:1');
    expect(held()).toEqual(['own:1:lama', NEW_HELD]);
  });

  it('from the setup names nothing for the recap', async () => {
    const { written, answer } = setUp({ stored: [OLD] });
    const kept = written.keep();
    await answer();
    await kept;
    expect(written.state().keptName).toBeNull();
  });

  it('from the recap says what it is called now, until the next session', async () => {
    const game = setUp();
    await playNew(game, round('baru', DAY_ONE));
    const done = game.written.keepPlayed();
    await game.answer();
    await done;
    expect(game.written.state()).toMatchObject({ keptName: KEPT, keepFailed: false });
    expect(game.held()).toEqual(['own:1:baru']);
    game.written.started();
    expect(game.written.state().keptName).toBeNull();
  });

  it('from the recap that is not stored names nothing, and the round can still be kept', async () => {
    const game = setUp();
    await playNew(game, round('baru'));
    const done = game.written.keepPlayed();
    await game.answer(false);
    await done;
    expect(game.written.state()).toEqual({ keepable: true, keptName: null, keepFailed: true });
  });
});

describe('a keep that failed', () => {
  async function failedKeep(picked: readonly string[] = []) {
    const game = setUp({ stored: [OLD], picked });
    void game.written.keep();
    await game.answer(false);
    expect(game.written.state().keepFailed).toBe(true);
    return game;
  }

  it('is over with the next try, before that answers', async () => {
    const { written } = await failedKeep();
    void written.keep();
    expect(written.state().keepFailed).toBe(false);
  });

  it('is over once a later round has copied the old one, also when that writing is called off', async () => {
    const { written, answer } = await failedKeep([LAST_ROUND_ID]);
    void written.store(round('baru'));
    expect(written.state().keepFailed).toBe(true);
    await answer();
    expect(written.state().keepFailed).toBe(false);
    written.callOff();
    expect(written.state().keepFailed).toBe(false);
  });

  it('is over once a session has started with cards that took its place', async () => {
    const game = await failedKeep();
    void game.written.store(round('baru'));
    await game.answer();
    expect(game.written.state().keepFailed).toBe(true);
    game.written.started();
    expect(game.written.state().keepFailed).toBe(false);
  });

  it('is still said when the round that took its place is called off', async () => {
    const { written, answer } = await failedKeep();
    void written.store(round('baru'));
    await answer();
    written.callOff();
    expect(written.state().keepFailed).toBe(true);
  });

  it('is still said when the next cards went to a deck of their own', async () => {
    const { written, answer } = await failedKeep([LAST_ROUND_ID]);
    void written.store(round('baru'));
    await answer(false);
    await answer();
    written.started();
    expect(written.state().keepFailed).toBe(true);
  });

  it('is over once a session has started without written cards', async () => {
    const { written, onChange } = await failedKeep();
    written.started();
    expect(written.state().keepFailed).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith(written.state());
  });
});

// Reached only while storage is slow. None of these is wanted; they are here so that a change to one is seen.
describe('as it is today, while a save is on its way', () => {
  it('a keep that fails after the next session has started is said there', async () => {
    const { written, answer } = setUp({ stored: [OLD] });
    void written.keep();
    void written.store(round('baru'));
    written.started();
    await answer(false);
    expect(written.state().keepFailed).toBe(true);
  });

  it('a round that is kept meanwhile comes back next to its copy when the new one is called off', async () => {
    const { written, answer, held } = setUp({ stored: [OLD] });
    void written.keep();
    void written.store(round('baru'));
    await answer();
    written.callOff();
    expect(held()).toEqual(['own:1:lama', OLD_HELD]);
  });

  it('a failed keep is no longer said when a session starts before the copy fails as well', async () => {
    const { written, answer, held } = ticked(OLD);
    void written.keep();
    await answer(false);
    void written.store(round('baru'));
    written.started();
    await answer(false);
    expect(held()).toContain(OLD_HELD);
    expect(written.state().keepFailed).toBe(false);
  });
});

describe('a round that is played while the old one is still being copied', () => {
  /** In a session with new cards, before the answer about the copy of the ticked round. */
  function playEarly() {
    const game = ticked(OLD);
    const saved = game.written.store(round('baru'));
    game.written.started();
    return { ...game, saved };
  }

  it('is stored, also when the writing after it is called off before its end', async () => {
    const { written, answer, held, saved } = playEarly();
    written.callOff();
    await answer();
    expect(held()).toEqual(['own:1:lama', NEW_HELD]);
    await answer();
    expect(await saved).toBe(true);
  });

  it('is stored in a deck of its own when the copy fails after that', async () => {
    const { written, answer, held } = playEarly();
    written.callOff();
    await answer(false);
    expect(held()).toEqual([OLD_HELD, 'own:2:baru']);
  });

  it('is not taken away by a writing that is called off once it is stored', async () => {
    const { written, answer, held } = playEarly();
    await answer();
    await answer();
    written.callOff();
    expect(held()).toEqual(['own:1:lama', NEW_HELD]);
  });

  it('is what a keep from its recap keeps, once it is stored', async () => {
    const { written, answer, held, calls } = playEarly();
    const done = written.keepPlayed();
    expect(calls).toEqual(['put own:1:lama']);
    await answer(); // the copy of the old round
    await answer(); // the new round
    await answer(); // its own copy
    await done;
    expect(held()).toEqual(['own:1:lama', 'own:2:baru']);
    expect(written.state()).toEqual({ keepable: true, keptName: KEPT_TWO, keepFailed: false });
  });

  it('is kept for a tap on its recap, also when the next session has started by then', async () => {
    const { written, answer, held } = playEarly();
    const done = written.keepPlayed();
    written.started();
    await answer();
    await answer();
    await answer();
    await done;
    expect(held()).toEqual(['own:1:lama', 'own:2:baru']);
    expect(written.state().keptName).toBeNull();
  });

  it('is not kept once more when it went to a deck of its own, and neither is the old one', async () => {
    const { written, answer, held } = playEarly();
    const done = written.keepPlayed();
    await answer(false);
    await answer();
    await done;
    expect(held()).toEqual([OLD_HELD, 'own:2:baru']);
    expect(written.state()).toEqual({ keepable: false, keptName: null, keepFailed: false });
  });

  it('has the next round wait for its place, which then overwrites it', async () => {
    const { written, answer, held, calls } = playEarly();
    const next = round('lagi');
    void written.store(next);
    expect(written.cards()).toBe(next);
    expect(calls).toEqual(['put own:1:lama']);
    await answer();
    expect(calls).toEqual(['put own:1:lama', `put ${NEW_HELD}`, `put ${LAST_ROUND_ID}:lagi`]);
    expect(held()).toEqual(['own:1:lama', `${LAST_ROUND_ID}:lagi`]);
  });

  it('comes back when the round after it, which waited for it, is called off', async () => {
    const { written, answer, held } = playEarly();
    void written.store(round('lagi'));
    await answer();
    written.callOff();
    expect(held()).toEqual(['own:1:lama', NEW_HELD]);
  });

  it('is left alone by a round that is called off while it waits', async () => {
    const { written, answer, held } = playEarly();
    const next = written.store(round('lagi'));
    written.callOff();
    await answer();
    expect(await next).toBe(false);
    expect(held()).toEqual(['own:1:lama', NEW_HELD]);
  });

  it('that ends up in a deck of its own leaves the session after it something to keep', async () => {
    const { written, answer, held } = playEarly();
    void written.store(round('lagi'));
    written.started();
    await answer(false); // the first try to copy the old round
    expect(written.state().keepable).toBe(true);
    await answer(); // the round that was played first
    await answer(); // the second try
    expect(held()).toEqual(['own:2:baru', 'own:3:lama', `${LAST_ROUND_ID}:lagi`]);
    expect(written.state().keepable).toBe(true);
  });

  it('does not come back later when the round after it was played as well', async () => {
    const { written, answer, held, tick } = playEarly();
    void written.store(round('lagi'));
    written.started();
    for (let saves = 0; saves < 3; saves++) await answer();
    tick(LAST_ROUND_ID);
    void written.store(round('akhir'));
    await answer();
    written.callOff();
    expect(held()).toEqual(['own:1:lama', 'own:2:lagi']);
  });
});

describe('what an earlier round leaves behind', () => {
  it('a round after one in a deck of its own can be kept again', async () => {
    const game = ticked(OLD);
    void game.written.store(round('baru'));
    await game.answer(false);
    await game.answer();
    game.written.started();
    expect(game.written.state().keepable).toBe(false);

    void game.written.store(round('lagi'));
    await game.answer();
    await game.answer();
    game.written.started();
    expect(game.written.state().keepable).toBe(true);
  });

  it('a round that was overwritten by one that was played does not come back', async () => {
    const game = setUp({ stored: [OLD] });
    await playNew(game, round('baru'));
    game.tick(LAST_ROUND_ID);
    void game.written.store(round('lagi'));
    await game.answer();
    game.written.callOff();
    expect(game.held()).toEqual(['own:1:baru']);
  });

  it('a round that came back once and was then copied does not come back again', async () => {
    const { written, answer, held, tick } = setUp({ stored: [OLD] });
    void written.store(round('baru'));
    await answer();
    written.callOff();
    await answer();
    tick(LAST_ROUND_ID);
    void written.store(round('lagi'));
    await answer();
    written.callOff();
    expect(held()).toEqual(['own:1:lama']);
  });

  it('the name of a keep that ends in the next session is not said there', async () => {
    const game = setUp();
    await playNew(game, round('baru'));
    const done = game.written.keepPlayed();
    void game.written.store(round('lagi'));
    game.written.started();
    await game.answer();
    await done;
    expect(game.held()).toEqual(['own:1:baru', `${LAST_ROUND_ID}:lagi`]);
    expect(game.written.state()).toEqual({ keepable: true, keptName: null, keepFailed: false });
  });
});
