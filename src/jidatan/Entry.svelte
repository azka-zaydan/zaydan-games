<script lang="ts">
  import { DECK_CARDS_MAX, addCard, newDeck, uniqueName, type CardError } from '../core/deck/edit';
  import { randomId } from '../core/deck/random';
  import { LAST_ROUND_ID } from '../core/deck/round';
  import type { Deck } from '../core/deck/types';
  import { CARD_TEXT_MAX } from '../core/deck/validate';
  import { outlook } from '../core/session/outlook';
  import type { CardsEach } from '../core/settings';
  import { t } from '../i18n';
  import { settleGate } from './settle';

  interface Props {
    players: readonly string[]; // in turn order
    cardsEach: CardsEach;
    pickedDecks: readonly Deck[]; // they play along with what is written
    ownNames: readonly string[]; // of the player's own decks, the round about to be replaced left out
    onwritten: (deck: Deck) => Promise<boolean>; // everyone has written; whether the deck was saved
    onstart: () => void;
    oncancel: () => void;
  }

  const { players, cardsEach, pickedDecks, ownNames, onwritten, onstart, oncancel }: Props = $props();

  // What was written so far. It gets its name when it is complete, and is never drawn.
  let deck = $state.raw(newDeck(LAST_ROUND_ID, '', 'jelasin', Date.now()));
  let turn = $state(0);
  let count = $state(0); // cards the player of this turn has written
  let holding = $state(false); // that player has taken the phone
  let failed = $state(false); // the finished deck was not saved

  let draft = $state('');
  let draftError = $state<CardError | null>(null);
  let draftInput = $state<HTMLInputElement>();

  const player = $derived(players[turn]); // undefined once everyone has written
  const ahead = $derived(outlook([...pickedDecks, deck], players));

  // Each step puts a button where the one that led to it was, and the phone has to change hands in between.
  const gate = settleGate(() => performance.now());
  gate.turn();

  /** The button that led to this screen is gone, and the focus with it. */
  function arrive(heading: HTMLElement): void {
    window.scrollTo(0, 0);
    heading.focus({ preventScroll: true });
  }

  function save(author: string): void {
    const added = addCard(deck, { id: randomId(), text: draft, author }, Date.now());
    draftError = added.ok ? null : added.reason;
    if (added.ok) {
      deck = added.deck;
      draft = '';
      count += 1;
      if (count >= cardsEach) {
        passOn();
        return;
      }
    }
    draftInput?.focus();
  }

  function take(): void {
    if (gate.settled()) holding = true;
  }

  function start(): void {
    if (gate.settled()) onstart();
  }

  function passOn(): void {
    gate.turn();
    turn += 1;
    count = 0;
    holding = false;
    if (turn >= players.length) finish();
  }

  function finish(): void {
    const name = uniqueName(t('round.name'), ownNames);
    deck = { ...deck, name };
    void onwritten(deck).then((saved) => {
      failed = !saved;
    });
  }

  function errorText(reason: CardError): string {
    switch (reason) {
      case 'duplicate':
        return t('entry.error.own');
      case 'full':
        return t('editor.error.full', { max: DECK_CARDS_MAX });
      case 'empty':
      case 'too-long':
        return t(`editor.error.${reason}`, { max: CARD_TEXT_MAX });
    }
  }

  const TITLE =
    'mt-4 font-display text-5xl leading-none font-medium tracking-tight text-balance wrap-anywhere roomy:text-6xl';
</script>

<main class="page-gutter game-column flex flex-1 flex-col pt-4 roomy:pt-10">
  <button type="button" class="btn-quiet self-start" onclick={oncancel}>
    {t('entry.cancel')}
  </button>

  {#if player === undefined}
    <h1 {@attach arrive} tabindex="-1" class={TITLE}>{t('entry.done.title')}</h1>
    {#if !ahead.playable}
      <p role="alert" class="mt-5 text-lg leading-relaxed text-pretty">{t('entry.done.none')}</p>
    {/if}
    {#if failed}
      <p role="alert" class="mt-5 mb-8 text-sm leading-relaxed text-pretty">{t('editor.failed')}</p>
    {/if}
    <div class="action-bar roomy:mt-12">
      <div class="action-row">
        {#if ahead.playable}
          <p class="font-mono text-sm text-pretty">{t('entry.done.count', { n: ahead.cards })}</p>
        {/if}
        <button type="button" disabled={!ahead.playable} class="btn-main" onclick={start}>{t('setup.start')}</button>
      </div>
    </div>
  {:else if !holding}
    <h1 {@attach arrive} tabindex="-1" class={TITLE}>{t('entry.pass', { name: player })}</h1>
    <p class="mt-5 mb-8 text-lg leading-relaxed text-pretty text-muted">{t('entry.pass.help')}</p>
    <div class="action-bar roomy:mt-12">
      <div class="action-row">
        <button type="button" class="btn-main min-w-0 wrap-anywhere" onclick={take}>
          {t('entry.ready', { name: player })}
        </button>
      </div>
    </div>
  {:else}
    <!-- Live, because the focus stays in the field while the heading counts on. -->
    <h1 {@attach arrive} tabindex="-1" aria-live="polite" class={TITLE}>
      {t('entry.title', { name: player, i: count + 1, n: cardsEach })}
    </h1>
    <form
      class="mt-8 mb-8"
      onsubmit={(event) => {
        event.preventDefault();
        save(player);
      }}
    >
      <label for="secret" class="font-mono text-sm text-muted">{t('entry.card')}</label>
      <div class="mt-2 flex gap-2">
        <!-- Without autocomplete the browser does not bring up what the others typed. -->
        <input
          id="secret"
          type="text"
          autocomplete="off"
          bind:this={draftInput}
          bind:value={draft}
          oninput={() => (draftError = null)}
          aria-invalid={draftError !== null}
          aria-describedby={draftError === null ? undefined : 'secret-error'}
          class="field"
        />
        <button type="submit" class="btn-line">{t('entry.save')}</button>
      </div>
      {#if draftError !== null}
        <p id="secret-error" role="alert" class="mt-2 text-sm leading-relaxed text-pretty">{errorText(draftError)}</p>
      {/if}
    </form>
  {/if}
</main>
