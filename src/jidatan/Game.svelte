<script lang="ts">
  import { OWN_PREFIX, newDeck, uniqueName } from '../core/deck/edit';
  import { randomId } from '../core/deck/random';
  import { LAST_ROUND_ID, isLastRound, keptRound, swapPick } from '../core/deck/round';
  import type { Deck } from '../core/deck/types';
  import type { Flip } from '../core/play/stage';
  import { DEFAULT_SETTINGS, type CardsEach, type Settings } from '../core/settings';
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
  import { isIOS } from '../device/platform';
  import { t } from '../i18n';
  import { PRESETS } from '../presets';
  import {
    canPromptInstall,
    installOffer,
    isStandalone,
    onInstallChange,
    promptInstall,
    type InstallOffer,
  } from '../pwa/prompt';
  import DeckEditor from './DeckEditor.svelte';
  import { browserDeckStore, browserDevices } from './devices';
  import Entry from './Entry.svelte';
  import InstallNudge from './InstallNudge.svelte';
  import { createLibrary, type LibraryState } from './library';
  import { dayName } from './names';
  import Players from './Players.svelte';
  import Rekap from './Rekap.svelte';
  import { createRuntime, type Snapshot } from './runtime';
  import Setup from './Setup.svelte';
  import Stage from './Stage.svelte';

  // How long the setup waits for what was stored before it shows the defaults.
  const LOAD_MS = 1000;
  // How long the main button of a new screen is deaf: the second tap of a double tap lands on it.
  const SETTLE_MS = 400;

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
  const decks = $derived([...own.decks, ...PRESETS]);
  const lastRound = $derived(own.decks.find(isLastRound) ?? null);
  const pickedDecks = $derived(decks.filter((deck) => picked.includes(deck.id)));
  const pickedCards = $derived(pickedDecks.reduce((sum, deck) => sum + deck.cards.length, 0));
  // The deck the editor was opened on, and whether it was made for that.
  let editing = $state.raw<{ deck: Deck; fresh: boolean } | null>(null);

  // Handed to the runtime as it is, so it is not made deeply reactive.
  let players = $state.raw<readonly string[]>([]);
  let playersChanged = false; // the player has added or removed a name
  let naming = $state(false); // on the way from the setup to a session with names
  let entering = $state(false); // past the names, at the secret cards
  // The secret cards of the session about to start, once everyone has written theirs.
  let secretDeck: Deck | null = null;
  // The stored round that `secretDeck` took the place of without keeping it, for when writing is called off.
  let replaced: Deck | null = null;
  let wrote = $state(false); // the session was started with cards its players wrote
  let keptName = $state<string | null>(null); // what the round was saved as from the recap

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
      return naming ? 'players' : 'setup';
    }
    return play.session.phase.name === 'rekap' ? 'rekap' : 'stage';
  });

  $effect(() => () => runtime.close());

  $effect(() => {
    const read = () => {
      offer = installOffer({ standalone: isStandalone(), canPrompt: canPromptInstall(), ios: isIOS() });
    };
    read(); // the browser may have offered before this component was there
    return onInstallChange(read);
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
    const decksLoad = library.load().then(applyStoredPicks);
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
  let shownAt = -Infinity; // when it took the place of another one

  // Each screen starts at its top, wherever the one before it was scrolled to.
  $effect(() => {
    if (shown !== null) shownAt = performance.now();
    shown = screen;
    if (screen !== 'setup') returning = true;
    if (screen !== 'stage') window.scrollTo(0, 0);
  });

  /** An action for the main button of a screen. */
  function onceSettled(run: () => void): () => void {
    return () => {
      if (performance.now() - shownAt >= SETTLE_MS) run();
    };
  }

  function isPlayable(id: string): boolean {
    return decks.some((deck) => deck.id === id && deck.cards.length > 0);
  }

  /** Ticks the stored picks whose decks are there: the built-in ones at once, own ones when they have loaded. */
  function applyStoredPicks(): void {
    if (storedPicks !== null) picked = storedPicks.filter(isPlayable);
  }

  function keepSettings(): void {
    settingsChanged = true;
    void saveSettings($state.snapshot(settings));
  }

  function savePicks(): void {
    picksChanged = true;
    storedPicks = null;
    void saveDeckIds($state.snapshot(picked));
  }

  function pick(ids: string[]): void {
    picked = ids;
    savePicks();
  }

  function unpick(id: string): void {
    if (picked.includes(id)) pick(picked.filter((other) => other !== id));
  }

  function createDeck(): void {
    if (nudgeSeen || isStandalone()) {
      openNewDeck();
      return;
    }
    nudgeSeen = true;
    void saveNudgeSeen();
    nudging = 'deck';
  }

  function install(): void {
    // The browser's question has to be asked inside the tap itself.
    if (offer === 'prompt') void promptInstall();
    else if (offer === 'steps') nudging = 'link';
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
    if (own.decks.some((deck) => deck.id === id)) void library.remove(id);
    unpick(id);
    editing = null;
  }

  function changePlayers(next: readonly string[]): void {
    playersChanged = true;
    players = next;
    void savePlayers(next);
  }

  function changeCardsEach(cardsEach: CardsEach): void {
    settings.cardsEach = cardsEach;
    keepSettings();
  }

  /** Saves the stored last round as a deck of its own, ticked if the round was; that deck's id. */
  function copyLastRound(): string | null {
    if (lastRound === null) return null;
    const taken = own.decks.filter((deck) => !isLastRound(deck)).map((deck) => deck.name);
    const name = uniqueName(t('round.keptName', { date: dayName(lastRound.createdAt) }), taken);
    const kept = keptRound(lastRound, OWN_PREFIX + randomId(), name, Date.now());
    void library.put(kept);
    const next = swapPick(picked, LAST_ROUND_ID, kept.id);
    if (next !== picked) pick([...next]);
    return kept.id;
  }

  /** What "simpen" does: the round moves to its own deck, where no later round reaches it. */
  function keepLastRound(): string | null {
    const id = copyLastRound();
    if (id !== null) void library.remove(LAST_ROUND_ID);
    return id;
  }

  function keepFromRecap(): void {
    const id = keepLastRound();
    keptName = own.decks.find((deck) => deck.id === id)?.name ?? null;
  }

  function keepSecretDeck(deck: Deck): Promise<boolean> {
    // A ticked round was picked to be played, so it is kept before the new one overwrites it.
    if (lastRound !== null) {
      if (picked.includes(lastRound.id)) copyLastRound();
      else replaced = lastRound;
    }
    secretDeck = deck;
    return library.put(deck);
  }

  function cancelWriting(): void {
    runtime.close(); // also calls off a start that waits for the sensors
    if (secretDeck !== null) void (replaced === null ? library.remove(secretDeck.id) : library.put(replaced));
    secretDeck = null;
    replaced = null;
    entering = false;
  }

  /** From the recap to a fresh round of secret cards; giving that up leads to the names. */
  function writeAgain(): void {
    naming = true;
    entering = true;
    runtime.close();
  }

  // Must reach the runtime inside the tap itself: browsers only unlock sensors and sound there.
  function start(): void {
    const session = secretDeck === null ? pickedDecks : [...pickedDecks, secretDeck];
    void runtime.start(session, $state.snapshot(settings), players).then((started) => {
      if (!started) return;
      // Until then the screen stays, also while the browser asks about the sensors. The recap leads back to the setup.
      naming = false;
      entering = false;
      wrote = secretDeck !== null;
      keptName = null;
      secretDeck = null;
      replaced = null;
    });
    void saveLastGame('jidatan');
  }
</script>

{#if !loaded}
  <p class="page-gutter pt-12">{t('jidatan.loading')}</p>
{:else if screen === 'nudge'}
  <InstallNudge oncontinue={leaveNudge} />
{:else if screen === 'editor' && editing !== null}
  <DeckEditor
    opened={editing.deck}
    fresh={editing.fresh}
    failed={own.failed}
    onsave={(changed) => library.put(changed)}
    ondelete={deleteDeck}
    onclose={closeEditor}
  />
{:else if screen === 'entry'}
  <Entry
    {players}
    cardsEach={settings.cardsEach}
    {pickedDecks}
    ownNames={own.decks.filter((deck) => !isLastRound(deck)).map((deck) => deck.name)}
    onwritten={keepSecretDeck}
    onstart={onceSettled(start)}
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
    onback={() => {
      naming = false;
    }}
  />
{:else if play === null}
  <Setup
    {decks}
    failed={own.failed}
    bind:picked
    pickedDecks={pickedDecks.length}
    {pickedCards}
    bind:settings
    {returning}
    {offer}
    oninstall={install}
    onpick={savePicks}
    oncreate={createDeck}
    onedit={(deck) => {
      editing = { deck, fresh: false };
    }}
    onkeep={keepLastRound}
    onsettings={keepSettings}
    onstart={onceSettled(start)}
    onnext={onceSettled(() => {
      naming = true;
    })}
  />
{:else if screen === 'rekap'}
  <Rekap
    session={play.session}
    writesCards={settings.cardsEach !== 0}
    round={wrote ? lastRound : null}
    {keptName}
    failed={own.failed}
    onkeep={keepFromRecap}
    onagain={(which) => void runtime.again(which)}
    onnewcards={writeAgain}
    onback={() => runtime.close()}
  />
{:else}
  <Stage
    {play}
    access={snapshot.access}
    now={snapshot.now}
    startedAt={snapshot.startedAt}
    bind:flip
    onact={(action, source) => runtime.act(action, source)}
  />
{/if}
