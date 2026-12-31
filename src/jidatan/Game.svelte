<script lang="ts">
  import { untrack } from 'svelte';
  import { OWN_PREFIX, newDeck, uniqueName } from '../core/deck/edit';
  import { randomId } from '../core/deck/random';
  import { LAST_ROUND_ID, isLastRound, keptRound, swapPick } from '../core/deck/round';
  import type { CardMedia, Deck } from '../core/deck/types';
  import { uniqueCredits } from '../core/media/credit';
  import { mediaIds } from '../core/media/refs';
  import type { Credit } from '../core/media/types';
  import type { Flip } from '../core/play/stage';
  import { shownMedia, type Visual } from '../core/play/view';
  import { DEFAULT_SETTINGS, type CardsEach, type Settings } from '../core/settings';
  import { findLinkData } from '../core/share/link';
  import {
    loadDeckIds,
    loadNudgeSeen,
    loadPlayers,
    loadSettings,
    saveDeckIds,
    saveLastGame,
    saveNudgeSeen,
    savePlayers,
    saveSettings,
  } from '../data/prefs';
  import { clearFragment, onFragment, readFragment } from '../device/address';
  import { createClipVideo } from '../device/clip-video';
  import { isIOS, prefersReducedMotion } from '../device/platform';
  import { t } from '../i18n';
  import { PRESETS, presetCredit } from '../presets';
  import {
    canPromptInstall,
    installOffer,
    isStandalone,
    onInstallChange,
    promptInstall,
    type InstallOffer,
  } from '../pwa/prompt';
  import { isReloading, onRecover, setBusy } from '../pwa/update';
  import { createClipPlayer } from './clip-player';
  import DeckEditor from './DeckEditor.svelte';
  import { after, browserDeckStore, browserDevices, browserGifs, browserMediaStore, browserUrlMaker } from './devices';
  import Entry from './Entry.svelte';
  import InstallNudge from './InstallNudge.svelte';
  import { createLibrary, type LibraryState } from './library';
  import { dayName } from './names';
  import { createPictures } from './pictures';
  import Players from './Players.svelte';
  import Receive from './Receive.svelte';
  import Rekap from './Rekap.svelte';
  import { createRuntime, type Snapshot } from './runtime';
  import { settleGate } from './settle';
  import Setup from './Setup.svelte';
  import Stage from './Stage.svelte';
  import { settledWithin } from './time-limit';

  // How long the setup waits for what was stored before it shows the defaults.
  const LOAD_MS = 1000;
  const NAMES_MS = 3000; // how long saving a received deck waits for the names of the own decks
  const AHEAD = 3; // of how many cards the GIFs are asked for before they come up
  // A tab does not turn into the installed app, but its page does match fullscreen while it is in fullscreen.
  const standalone = isStandalone();

  let settings = $state<Settings>({ ...DEFAULT_SETTINGS });
  let picked = $state<string[]>([]);
  let settingsChanged = false; // the player has changed a setting
  // What was picked the last time; null until it is in and once the player has picked since.
  let storedPicks: string[] | null = null;
  let picksChanged = false; // the player has picked or unpicked a deck
  let loaded = $state(false);
  let flip = $state<Flip>('none');
  let returning = $state(false); // the player has been on another screen than the setup

  const runtime = createRuntime(browserDevices(), (next) => {
    snapshot = next;
  });
  // Replaced on every frame, so it is not made deeply reactive.
  let snapshot = $state.raw<Snapshot>(runtime.snapshot());
  const play = $derived(snapshot.play);

  const library = createLibrary(browserDeckStore(), (next) => {
    own = next;
  });
  let own = $state.raw<LibraryState>(library.state());
  let ownLoad: Promise<unknown> = Promise.resolve(); // done once the stored decks are in `own`
  const decks = $derived([...own.decks, ...PRESETS]);
  const lastRound = $derived(own.decks.find(isLastRound) ?? null);
  const pickedDecks = $derived(decks.filter((deck) => picked.includes(deck.id)));
  const pickedCards = $derived(pickedDecks.reduce((sum, deck) => sum + deck.cards.length, 0));
  // The deck the editor was opened on, and whether it was made for that.
  let editing = $state.raw<{ deck: Deck; fresh: boolean } | null>(null);
  const mediaStore = browserMediaStore();
  const pictures = createPictures(mediaStore, browserUrlMaker(), presetCredit, browserGifs());

  // One for as long as the page is open: a phone lets a video start by itself only after a tap has played that very one.
  const video = createClipVideo();
  const clipPlayer = createClipPlayer(video, after);

  const cardMedia = $derived(play?.session.current?.media);
  // Kept with the media it belongs to, so that a card never shows the picture of the one before it.
  let found = $state.raw<{ media: CardMedia; visual: Visual | null } | null>(null);
  const visual = $derived(found !== null && found.media === cardMedia ? found.visual : null);
  // Two steps, because `play` is replaced on every frame and the pile only when a card is dealt.
  const pile = $derived(play?.session.pile ?? []);
  const upNext = $derived(pile.slice(0, AHEAD).map((card) => card.media));
  let credits = $state.raw<readonly Credit[]>([]); // of the pictures that came up, for the recap

  // Handed to the runtime as it is, so it is not made deeply reactive.
  let players = $state.raw<readonly string[]>([]);
  let playersChanged = false; // the player has added or removed a name
  let naming = $state(false); // on the way from the setup to a session with names
  let entering = $state(false); // past the names, at the secret cards
  // The secret cards of the session about to start, once everyone has written theirs.
  let secretDeck: Deck | null = null;
  // The id `secretDeck` was stored under; null while nothing of it is in storage.
  let writtenId: string | null = null;
  // The stored round that `secretDeck` took the place of without keeping it, for when writing is called off.
  let replaced: Deck | null = null;
  let calledOff = 0; // how often writing was called off, so that a save still waiting for a copy is dropped
  // The written cards could not go where the next round overwrites them, so the recap has nothing to keep.
  let apart = $state(false);
  let wrote = $state(false); // the session was started with cards its players wrote
  let keptName = $state<string | null>(null); // what the round was saved as from the recap
  let keeping = false; // a "simpen" waits for its copy to be saved
  // The latest "simpen" was not stored. Taking its copy out again succeeds, which clears `own.failed`.
  let keepFailed = $state(false);

  let arrived = $state<string | null>(null); // a link to a deck that came with the address and is not opened yet
  let receiving = $state(false); // taking in a deck from a link or a file
  let awaitsVersion = $state(false); // its link needs a newer version of the game, which a reload brings
  let starting = $state.raw<object | null>(null); // the latest "mulai", until its round is there or was called off

  // Which way led to the message about installing: only the first own deck goes on to the editor.
  let nudging = $state<'deck' | 'link' | null>(null);
  let offer = $state<InstallOffer | null>(null); // what the setup's install link does
  // Counts as seen until the stored answer is in, so that nobody waits for it.
  let nudgeSeen = true;

  const screen = $derived.by(() => {
    if (play === null) {
      if (nudging !== null) return 'nudge';
      if (editing !== null) return 'editor';
      if (entering) return 'entry';
      if (naming) return 'players';
      // The browser may be asking about the sensors, and the round comes right after.
      return receiving || (arrived !== null && starting === null) ? 'receive' : 'setup';
    }
    return play.session.phase.name === 'rekap' ? 'rekap' : 'stage';
  });

  let pending = $state(0); // saves on their way to the storage, and a question of the browser that is open
  // Whether nothing would be lost if the page was loaded again now. A deck that storage did not take is only here, and so
  // is the line that says a round was not kept.
  const atRest = $derived(
    pending === 0 &&
      !own.failed &&
      !keepFailed &&
      (screen === 'setup' ? starting === null : screen === 'receive' && awaitsVersion),
  );
  $effect(() => setBusy(!atRest));

  $effect(() => () => runtime.close());
  $effect(() => () => pictures.close());

  // Only the editor and a session show pictures, so the URLs go when either is left.
  const showsPictures = $derived(editing !== null || play !== null);
  $effect(() => {
    if (showsPictures) return () => pictures.close();
  });

  $effect(() => {
    const media = cardMedia;
    if (!media) return;
    let current = true;
    void findVisual(media).then((visual) => {
      if (current) found = { media, visual };
    });
    return () => {
      current = false;
      found = null; // the URL may be revoked before the same card comes up again
    };
  });

  $effect(() => askAhead(upNext));

  const ended = $derived(play?.session.phase.name === 'rekap' ? play.session : null);
  $effect(() => {
    if (ended === null) return;
    let current = true;
    void Promise.all(shownMedia(ended).map((media) => pictures.credit(media))).then((all) => {
      if (current) credits = uniqueCredits(all);
    });
    return () => {
      current = false;
      credits = [];
    };
  });

  $effect(() => {
    const read = () => {
      offer = installOffer({ standalone, canPrompt: canPromptInstall(), ios: isIOS() });
    };
    read(); // the browser may have offered before this component was there
    return onInstallChange(read);
  });

  $effect(() => {
    let left = false; // a link was left in the address
    const take = (fragment: string) => {
      if (!fragment.startsWith('#d=')) return;
      // The page that comes next finds the link in the address, where this one leaves it.
      left = isReloading();
      if (left) return;
      arrived = fragment;
      const link = findLinkData(fragment);
      // One of a later version stays in the address: once the game is updated, a reload brings the deck up.
      if (!link.ok && link.reason === 'version') return;
      clearFragment(); // so that a reload does not bring the deck up again
    };
    take(readFragment());
    const stopTaking = onFragment(take);
    // No page came next.
    const stopRecovering = onRecover(() => {
      if (left) take(readFragment());
    });
    return () => {
      stopTaking();
      stopRecovering();
    };
  });

  $effect(() => {
    const giveUp = setTimeout(() => {
      loaded = true;
    }, LOAD_MS);
    // What comes in late is still used, except where the player has changed that very thing by now.
    const settingsLoad = loadSettings().then((stored) => {
      if (!settingsChanged) settings = stored;
    });
    const picksLoad = loadDeckIds().then((ids) => {
      if (picksChanged) return;
      storedPicks = ids;
      applyStoredPicks();
    });
    const decksLoad = library.load().then((complete) => {
      applyStoredPicks();
      // A deck or card that is stored but not here may still use its picture.
      if (complete) void pictures.sweep(library.state().decks, Date.now());
    });
    ownLoad = decksLoad;
    const nudgeLoad = loadNudgeSeen().then((seen) => {
      nudgeSeen = seen;
    });
    const playersLoad = loadPlayers().then((stored) => {
      if (!playersChanged) players = stored;
    });
    void Promise.all([settingsLoad, picksLoad, decksLoad, nudgeLoad, playersLoad]).then(() => {
      loaded = true;
    });
    return () => clearTimeout(giveUp);
  });

  let shown: typeof screen | null = null; // the screen the player is on
  const gate = settleGate(() => performance.now()); // turns when it takes the place of another one

  // Each screen starts at its top, wherever the one before it was scrolled to.
  $effect(() => {
    if (shown !== null) gate.turn();
    shown = screen;
    if (screen !== 'setup') returning = true;
    if (screen !== 'stage') window.scrollTo(0, 0);
  });

  const gifsMove = () => settings.gifMotion && !prefersReducedMotion();

  async function findVisual(media: CardMedia): Promise<Visual | null> {
    if (media.kind === 'gif') {
      // Costs nothing when all are known. After a lookup that failed, one request then does for the rest of the round.
      // Untracked: a pile that changes does not change this card.
      pictures.warm([media, ...untrack(() => pile).map((card) => card.media)]);
      const clip = await pictures.clip(media);
      return clip && { kind: 'clip', clip, moving: gifsMove() };
    }
    const url = await pictures.url(media);
    return url === null ? null : { kind: 'image', url };
  }

  function askAhead(media: readonly (CardMedia | undefined)[]): void {
    // One that holds still shows without its video, and so does each one where no video may start.
    if (gifsMove() && !clipPlayer.refused) pictures.ahead(media);
  }

  /** Makes the pictures of a round that starts ready. Nothing waits for it. */
  function warmRound(media: readonly (CardMedia | undefined)[]): void {
    pictures.warm(media);
    // The pile is there before its GIFs are known, and only those that are can be asked for ahead.
    void Promise.all(media.map((one) => pictures.clip(one))).then(() => askAhead(upNext));
  }

  /** An action for a button that comes up where the one that led to its screen was. */
  function onceSettled<Args extends unknown[]>(run: (...args: Args) => void): (...args: Args) => void {
    return (...args) => {
      if (gate.settled()) run(...args);
    };
  }

  function isPlayable(id: string): boolean {
    return decks.some((deck) => deck.id === id && deck.cards.length > 0);
  }

  /** Ticks the stored picks whose decks are there: the built-in ones at once, own ones when they have loaded. */
  function applyStoredPicks(): void {
    if (storedPicks !== null) picked = storedPicks.filter(isPlayable);
  }

  /** Has a new version of the game wait until `work` is done. */
  function hold<T>(work: Promise<T>): Promise<T> {
    pending += 1;
    const done = () => {
      pending -= 1;
    };
    void work.then(done, done);
    return work;
  }

  const putDeck = (deck: Deck) => hold(library.put(deck));
  const removeDeck = (id: string) => hold(library.remove(id));

  function keepSettings(): void {
    settingsChanged = true;
    void hold(saveSettings($state.snapshot(settings)));
  }

  function savePicks(): void {
    picksChanged = true;
    storedPicks = null;
    void hold(saveDeckIds($state.snapshot(picked)));
  }

  function pick(ids: string[]): void {
    picked = ids;
    savePicks();
  }

  function unpick(id: string): void {
    if (picked.includes(id)) pick(picked.filter((other) => other !== id));
  }

  function createDeck(): void {
    if (nudgeSeen || standalone) {
      openNewDeck();
      return;
    }
    nudgeSeen = true;
    void hold(saveNudgeSeen());
    nudging = 'deck';
  }

  function install(): void {
    // The browser's question has to be asked inside the tap itself.
    if (offer === 'prompt') void hold(promptInstall());
    else if (offer === 'steps') {
      nudgeSeen = true;
      void hold(saveNudgeSeen());
      nudging = 'link';
    }
  }

  function leaveNudge(): void {
    // The answer to the install question may come after the player went on without it.
    if (nudging === null) return;
    const from = nudging;
    nudging = null;
    if (from === 'deck') openNewDeck();
  }

  function openNewDeck(): void {
    const now = Date.now();
    const name = uniqueName(
      t('editor.defaultName', { date: dayName(now) }),
      own.decks.map((deck) => deck.name),
    );
    editing = { deck: newDeck(OWN_PREFIX + randomId(), name, 'jelasin', now), fresh: true };
  }

  function closeEditor(): void {
    if (editing === null) return;
    const { deck, fresh } = editing;
    if (!isPlayable(deck.id)) unpick(deck.id);
    else if (fresh) pick([...picked, deck.id]);
    editing = null;
  }

  function deleteDeck(): void {
    if (editing === null) return;
    const { id } = editing.deck;
    // A deck that never had a card was never kept.
    const held = own.decks.find((deck) => deck.id === id);
    if (held) {
      void removeDeck(id).then((removed) => {
        if (removed) release(mediaIds(held));
      });
    }
    unpick(id);
    editing = null;
  }

  async function saveDeck(changed: Deck): Promise<boolean> {
    const before = library.state().decks.find((deck) => deck.id === changed.id);
    const saved = await putDeck(changed);
    // Only what this change took out: a later one may not be stored, and storage then still has its pictures in use.
    if (saved && before) {
      const still = mediaIds(changed);
      release(mediaIds(before).filter((id) => !still.includes(id)));
    }
    return saved;
  }

  /** Keeps a deck that came from somebody else. One that storage does not take is taken out again. */
  async function saveReceived(deck: Deck): Promise<boolean> {
    if (await putDeck(deck)) return true;
    void removeDeck(deck.id);
    return false;
  }

  /**
   * The names of all own decks, also when the screen came up before those were loaded. A load can take forever, while an
   * older page holds the database; then the names known by now have to do.
   */
  async function takenNames(): Promise<string[]> {
    await settledWithin(ownLoad, NAMES_MS, after);
    return own.decks.map((deck) => deck.name);
  }

  function leaveReceive(savedId: string | null): void {
    receiving = false;
    if (savedId !== null) pick([...picked, savedId]);
  }

  /** Removes stored pictures, except those an own deck points at by now. */
  function release(ids: readonly string[]): void {
    void pictures.release(ids, library.state().decks);
  }

  function changePlayers(next: readonly string[]): void {
    playersChanged = true;
    players = next;
    void hold(savePlayers(next));
  }

  function changeCardsEach(cardsEach: CardsEach): void {
    settings.cardsEach = cardsEach;
    keepSettings();
  }

  /**
   * Saves the stored last round as a deck of its own, ticked if the round was. That deck once it is stored;
   * null when there is no round or storage does not take the copy, which is then taken out again.
   */
  async function copyLastRound(): Promise<Deck | null> {
    if (lastRound === null) return null;
    const taken = own.decks.filter((deck) => !isLastRound(deck)).map((deck) => deck.name);
    const name = uniqueName(t('round.keptName', { date: dayName(lastRound.createdAt) }), taken);
    const kept = keptRound(lastRound, OWN_PREFIX + randomId(), name, Date.now());
    if (!(await putDeck(kept))) {
      void removeDeck(kept.id);
      return null;
    }
    keepFailed = false; // of an earlier try, on this same round
    const next = swapPick(picked, LAST_ROUND_ID, kept.id);
    if (next !== picked) pick([...next]);
    return kept;
  }

  /** What "simpen" does: the round moves to its own deck, where no later round reaches it. */
  async function keepLastRound(): Promise<string | null> {
    const round = lastRound;
    if (keeping || round === null) return null;
    keeping = true;
    keepFailed = false;
    const kept = await copyLastRound();
    keeping = false;
    keepFailed = kept === null;
    // A round written in the meantime is in its place by now, and stays.
    if (kept !== null && own.decks.includes(round)) void removeDeck(LAST_ROUND_ID);
    return kept?.id ?? null;
  }

  async function keepFromRecap(): Promise<void> {
    const id = await hold(keepLastRound());
    if (id !== null) keptName = own.decks.find((deck) => deck.id === id)?.name ?? null;
  }

  async function keepSecretDeck(deck: Deck): Promise<boolean> {
    const calls = calledOff;
    // "mulai" does not wait for storage, so the cards are there to be played at once.
    secretDeck = deck;
    apart = false;
    let written = deck;
    // A ticked round was picked to be played, so it is kept before the new one overwrites it.
    if (lastRound !== null) {
      if (!picked.includes(lastRound.id)) replaced = lastRound;
      else {
        const kept = await copyLastRound();
        if (calls !== calledOff) return false;
        if (kept === null) {
          written = { ...deck, id: OWN_PREFIX + randomId() };
          apart = true;
        }
      }
    }
    // Not when the session has started by now: there is no writing left to call off.
    if (secretDeck === deck) writtenId = written.id;
    return putDeck(written);
  }

  /** Calls off a start that waits for the answer about the sensors. */
  function callOffStart(): void {
    runtime.close();
    starting = null;
    pictures.close(); // which had its pictures made ready
  }

  function leaveNames(): void {
    callOffStart();
    naming = false;
  }

  function cancelWriting(): void {
    callOffStart();
    calledOff += 1;
    if (writtenId !== null) void (replaced === null ? removeDeck(writtenId) : putDeck(replaced));
    secretDeck = null;
    writtenId = null;
    replaced = null;
    entering = false;
  }

  /** From the recap to a fresh round of secret cards; giving that up leads to the names. */
  function writeAgain(): void {
    naming = true;
    entering = true;
    runtime.close();
  }

  function again(which: 'all' | 'unguessed'): void {
    clipPlayer.startOver();
    void runtime.again(which).then((started) => {
      if (started) warmRound(pile.map((card) => card.media));
    });
  }

  // Must reach the runtime inside the tap itself: browsers only unlock sensors, sound and video there.
  function start(): void {
    clipPlayer.startOver();
    const session = secretDeck === null ? pickedDecks : [...pickedDecks, secretDeck];
    const mine = {};
    starting = mine;
    void runtime.start(session, $state.snapshot(settings), players).then((started) => {
      if (starting === mine) starting = null;
      if (!started) return;
      // Until then the screen stays, also while the browser asks about the sensors. The recap leads back to the setup.
      naming = false;
      entering = false;
      wrote = secretDeck !== null;
      if (wrote && !apart) keepFailed = false; // these cards took the place of the round that was not kept
      keptName = null;
      secretDeck = null;
      writtenId = null;
      replaced = null;
    });
    // Not a device call, so it comes after those.
    warmRound(session.flatMap((deck) => deck.cards.map((card) => card.media)));
    void saveLastGame('jidatan');
  }
</script>

<!-- Where the video is while no stage has it. It stays in the page and is never `display: none`. -->
<div
  class="pointer-events-none fixed top-0 left-0 size-px overflow-hidden opacity-0"
  {@attach (place) => place.append(video)}
></div>

{#if !loaded}
  <p class="page-gutter pt-12">{t('jidatan.loading')}</p>
{:else if screen === 'nudge'}
  <InstallNudge oncontinue={leaveNudge} />
{:else if screen === 'editor' && editing !== null}
  <DeckEditor
    opened={editing.deck}
    fresh={editing.fresh}
    failed={own.failed}
    {pictures}
    loadMedia={mediaStore.load}
    onsave={saveDeck}
    ondiscard={(mediaId) => release([mediaId])}
    ondelete={deleteDeck}
    onclose={onceSettled(closeEditor)}
  />
{:else if screen === 'entry'}
  <Entry
    {players}
    cardsEach={settings.cardsEach}
    {pickedDecks}
    ownNames={own.decks.filter((deck) => !isLastRound(deck)).map((deck) => deck.name)}
    onwritten={keepSecretDeck}
    onstart={start}
    oncancel={cancelWriting}
  />
{:else if screen === 'players'}
  <Players
    {players}
    hasCards={pickedCards > 0}
    cardsEach={settings.cardsEach}
    onchange={changePlayers}
    oncardsEach={changeCardsEach}
    onstart={onceSettled(start)}
    onwrite={onceSettled(() => {
      entering = true;
    })}
    onback={leaveNames}
  />
{:else if screen === 'receive'}
  <Receive
    {arrived}
    taken={takenNames}
    {pictures}
    onopened={() => {
      receiving = true;
      arrived = null;
    }}
    onsave={saveReceived}
    onrest={(rest) => {
      awaitsVersion = rest;
    }}
    onrelease={release}
    onclose={leaveReceive}
  />
{:else if play === null}
  <Setup
    {decks}
    failed={own.failed || keepFailed}
    bind:picked
    pickedDecks={pickedDecks.length}
    {pickedCards}
    bind:settings
    {returning}
    {offer}
    iosApp={standalone && isIOS()}
    oninstall={install}
    onpick={savePicks}
    oncreate={createDeck}
    onreceive={() => {
      receiving = true;
    }}
    onedit={(deck) => {
      editing = { deck, fresh: false };
    }}
    onkeep={() => hold(keepLastRound())}
    onsettings={keepSettings}
    onstart={onceSettled(start)}
    onnext={onceSettled(() => {
      naming = true;
    })}
  />
{:else if screen === 'rekap'}
  <Rekap
    session={play.session}
    {credits}
    writesCards={settings.cardsEach !== 0}
    round={wrote && !apart ? lastRound : null}
    {keptName}
    failed={own.failed || keepFailed}
    onkeep={() => void keepFromRecap()}
    onagain={onceSettled(again)}
    onnewcards={onceSettled(writeAgain)}
    onback={onceSettled(() => runtime.close())}
  />
{:else}
  <Stage
    {play}
    {visual}
    {video}
    {clipPlayer}
    access={snapshot.access}
    now={snapshot.now}
    startedAt={snapshot.startedAt}
    bind:flip
    onact={(action, source) => runtime.act(action, source)}
  />
{/if}
