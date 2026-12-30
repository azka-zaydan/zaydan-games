<script lang="ts">
  import { DECK_CARDS_MAX, addCard, newDeck, uniqueName, type CardError } from '../core/deck/edit';
  import { randomId } from '../core/deck/random';
  import { LAST_ROUND_ID } from '../core/deck/round';
  import type { Deck } from '../core/deck/types';
  import { CARD_TEXT_MAX } from '../core/deck/validate';
  import { outlook } from '../core/session/outlook';
  import type { CardsEach } from '../core/settings';
  import { t } from '../i18n';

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

  function passOn(): void {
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
  const BAR =
    'sticky bottom-0 mt-auto flex items-center justify-between gap-4 border-t border-ink bg-paper pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]';
  const MAIN_BUTTON =
    'min-h-12 cursor-pointer rounded-md bg-cobalt px-8 font-mono font-bold text-paper hover:bg-ink';
</script>

<main class="page-gutter mx-auto flex w-full max-w-[46rem] flex-1 flex-col pt-4 roomy:pt-10">
  <button type="button" class="link-quiet min-w-11 cursor-pointer self-start" onclick={oncancel}>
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
    <div class={BAR}>
      {#if ahead.playable}
        <p class="min-w-0 font-mono text-sm text-pretty">{t('entry.done.count', { n: ahead.cards })}</p>
      {/if}
      <button
        type="button"
        disabled={!ahead.playable}
        class={[
          MAIN_BUTTON,
          'ml-auto shrink-0 disabled:cursor-default disabled:bg-hairline disabled:text-muted',
        ]}
        onclick={onstart}
      >
        {t('setup.start')}
      </button>
    </div>
  {:else if !holding}
    <h1 {@attach arrive} tabindex="-1" class={TITLE}>{t('entry.pass', { name: player })}</h1>
    <p class="mt-5 mb-8 text-lg leading-relaxed text-pretty text-muted">{t('entry.pass.help')}</p>
    <div class={BAR}>
      <button
        type="button"
        class={[MAIN_BUTTON, 'ml-auto min-w-0 py-2 wrap-anywhere']}
        onclick={() => {
          holding = true;
        }}
      >
        {t('entry.ready', { name: player })}
      </button>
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
          class="min-h-12 w-full min-w-0 rounded-md border border-ink bg-card px-3"
        />
        <button
          type="submit"
          class="min-h-12 shrink-0 cursor-pointer rounded-md border border-ink px-4 font-mono text-sm hover:bg-ink hover:text-paper"
        >
          {t('entry.save')}
        </button>
      </div>
      {#if draftError !== null}
        <p id="secret-error" role="alert" class="mt-2 text-sm leading-relaxed text-pretty">{errorText(draftError)}</p>
      {/if}
    </form>
  {/if}
</main>
