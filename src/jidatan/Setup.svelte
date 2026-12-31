<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { isPreset } from '../core/deck/edit';
  import { previewCards } from '../core/deck/preview';
  import { createRng } from '../core/deck/random';
  import { isLastRound } from '../core/deck/round';
  import type { Deck } from '../core/deck/types';
  import type { Settings } from '../core/settings';
  import { hasCoarsePointer, hasFinePointer } from '../device/platform';
  import { randomSeed } from '../device/random';
  import { t } from '../i18n';
  import type { InstallOffer } from '../pwa/prompt';
  import { settleGate } from './settle';
  import SettingsPanel from './SettingsPanel.svelte';

  interface Props {
    decks: readonly Deck[]; // the player's own and the built-in ones
    failed: boolean; // a change to an own deck, or the removal of one, is not stored
    picked: string[]; // deck ids
    pickedDecks: number; // how many decks are picked
    pickedCards: number; // and how many cards they hold together
    settings: Settings;
    returning: boolean; // the player comes back from another screen
    offer: InstallOffer | null; // whether installing can be offered, and how
    iosApp: boolean; // runs from the Home Screen of an iPhone or iPad, where Safari's decks are out of reach
    oninstall: () => void;
    onpick: () => void; // the player changed `picked`
    oncreate: () => void;
    onreceive: () => void; // the player has a link to a deck
    onedit: (deck: Deck) => void; // one of the player's own
    // Saves the last round as a deck of its own: that deck's id, or null when it was not kept.
    onkeep: (round: Deck) => Promise<string | null>;
    onsettings: () => void; // the player changed `settings`
    onstart: () => void;
    onnext: () => void; // takes the place of `onstart` while the players have names
  }

  let {
    decks,
    failed,
    picked = $bindable(),
    pickedDecks,
    pickedCards,
    settings = $bindable(),
    returning,
    offer,
    iosApp,
    oninstall,
    onpick,
    oncreate,
    onreceive,
    onedit,
    onkeep,
    onsettings,
    onstart,
    onnext,
  }: Props = $props();

  let title: HTMLElement;
  let createButton: HTMLButtonElement;
  let installLink = $state<HTMLButtonElement>();

  // The button that led here is gone, and the focus with it. A first visit starts where the browser starts.
  onMount(() => {
    if (!returning) return;
    title.focus({ preventScroll: true });
    arrival.turn();
  });

  // The link to the hub is where the "balik" of the screen before was, and a deck where its main button was.
  const arrival = settleGate(() => performance.now());

  /** For a link or a tick box, which acts by itself unless its click is called off. */
  function onceArrived(event: MouseEvent): void {
    if (!arrival.settled()) event.preventDefault();
  }

  // The link goes away once the browser's offer is used up. This runs while it is still on the page.
  $effect.pre(() => {
    if (offer !== null) return;
    if (installLink && document.activeElement === installLink) void tick().then(() => createButton.focus());
  });

  const howToAnswer = $derived.by(() => {
    if (settings.sensitivity === 'mati') return 'setup.how.3.mati';
    return settings.tiltMeans === 'nunduk-benar' ? 'setup.how.3' : 'setup.how.3.dongak';
  });
  // Nobody holds a laptop to the forehead: there the friends look at the screen, and one of them has the keys.
  const mouseOnly = hasFinePointer() && !hasCoarsePointer();
  const howTo = $derived(
    mouseOnly
      ? (['setup.how.1.screen', 'setup.how.2.screen', 'setup.how.3.screen'] as const)
      : (['setup.how.1', 'setup.how.2', howToAnswer] as const),
  );

  const ownDecks = $derived(decks.filter((deck) => !isPreset(deck)));
  const presets = $derived(decks.filter(isPreset));
  // Without own decks there is something to pick first. Settled once, so that no list moves away from under a finger.
  const presetsFirst = untrack(() => ownDecks.length === 0);

  const status = $derived.by(() => {
    if (pickedDecks > 0) return t('setup.total', { decks: pickedDecks, cards: pickedCards });
    return t(settings.named ? 'setup.none.named' : 'setup.none');
  });

  // One seed for as long as the screen is open: the cards shown stay put, and the next visit shows others.
  const seed = randomSeed();

  // The "ubah" of the kept deck shows up where "simpen" was, so the second tap of a double tap would land on it.
  let keeping = false;
  const kept = settleGate(() => performance.now());

  /** The button goes away with its row, so the focus moves to the same place on the deck it became. */
  async function keep(round: Deck): Promise<void> {
    if (keeping) return;
    keeping = true;
    const id = await onkeep(round);
    keeping = false;
    if (id === null) return;
    kept.turn();
    await tick();
    document.getElementById(`deck-${id}-edit`)?.focus();
  }

  function edit(deck: Deck): void {
    if (!keeping && kept.settled()) onedit(deck);
  }

  // The cards of an own deck are a secret, so only a built-in one gives any away.
  function sampleLine(deck: Deck): string | null {
    if (isLastRound(deck)) return t('setup.round.note');
    if (!isPreset(deck)) return null;
    const shown = previewCards(deck.cards, createRng(seed));
    const cards = shown.join('\u00a0· '); // the space that does not break keeps a dot off the start of a line
    return shown.length < deck.cards.length ? t('setup.sample.more', { cards }) : cards;
  }

  // The last column is for the button of an own deck. A built-in one leaves it empty, so that their counts line up;
  // on a narrow screen the counts are under the name, and it has the whole width.
  const DECK_ROW = 'items-center gap-x-4 border-t border-hairline sm:grid sm:grid-cols-[minmax(0,1fr)_3.5rem]';
</script>

{#snippet deckLabel(deck: Deck)}
  {const sample = $derived(sampleLine(deck))}
  <label class="group flex min-h-16 min-w-0 flex-1 cursor-pointer items-center gap-4 py-3 has-disabled:cursor-default">
    <input
      type="checkbox"
      value={deck.id}
      bind:group={picked}
      disabled={deck.cards.length === 0}
      onclick={onceArrived}
      onchange={onpick}
      aria-labelledby="deck-{deck.id}-name"
      aria-describedby={sample ? `deck-${deck.id}-sample` : undefined}
      class="clear-of-bar size-5 shrink-0 cursor-pointer accent-cobalt disabled:cursor-default"
    />
    <span class="flex min-w-0 flex-1 flex-col gap-1">
      <span
        id="deck-{deck.id}-name"
        class="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
      >
        <span
          class="min-w-0 font-display text-2xl leading-tight font-medium wrap-anywhere group-has-checked:text-cobalt group-has-disabled:text-muted group-has-enabled:group-hover:text-cobalt"
        >
          {deck.name}
        </span>
        <span class="flex shrink-0 gap-4 font-mono text-sm text-muted">
          <span>{t('setup.cards', { n: deck.cards.length })}</span>
          <span class="sm:w-[8ch] sm:text-right">{t(`style.${deck.style}`)}</span>
        </span>
      </span>
      {#if sample}
        <!-- Lines of whole pixels: the page scrolls by those, and the bar would stop short of the bottom of the screen. -->
        <span id="deck-{deck.id}-sample" data-sample class="text-sm leading-5 text-pretty text-muted">
          {sample}
        </span>
      {/if}
    </span>
  </label>
{/snippet}

{#snippet ownSection()}
  <section class="mt-10">
    <h2 id="own-decks" class="mb-2 font-mono text-sm text-muted">{t('setup.decks.own')}</h2>
    {#if ownDecks.length === 0}
      <p class="leading-relaxed text-pretty text-muted">{t(iosApp ? 'setup.own.none.installed' : 'setup.own.none')}</p>
    {:else}
      <ul role="list" aria-labelledby="own-decks">
        {#each ownDecks as deck (deck.id)}
          <li class={['grid grid-cols-[minmax(0,1fr)_auto]', DECK_ROW]}>
            {@render deckLabel(deck)}
            <!-- The last round is never edited: the next one overwrites it. -->
            {#if isLastRound(deck)}
              <button
                type="button"
                aria-label={t('setup.round.keep.label', { name: deck.name })}
                class="btn-quiet clear-of-bar justify-end"
                onclick={() => keep(deck)}
              >
                {t('setup.round.keep')}
              </button>
            {:else}
              <button
                type="button"
                id="deck-{deck.id}-edit"
                aria-label={t('setup.edit.label', { name: deck.name })}
                class="btn-quiet clear-of-bar justify-end"
                onclick={() => edit(deck)}
              >
                {t('setup.edit')}
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if failed}
      <p role="alert" class="mt-3 text-sm leading-relaxed text-pretty">{t('setup.own.failed')}</p>
    {/if}
    <div class="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
      <button bind:this={createButton} type="button" class="btn-line clear-of-bar" onclick={oncreate}>
        {t('setup.create')}
      </button>
      <button type="button" class="btn-quiet clear-of-bar" onclick={onreceive}>
        {t('setup.receive')}
      </button>
      {#if offer !== null}
        <button bind:this={installLink} type="button" class="btn-quiet clear-of-bar" onclick={oninstall}>
          {t('setup.install')}
        </button>
      {/if}
    </div>
  </section>
{/snippet}

{#snippet presetSection()}
  <section class="mt-10">
    <h2 id="decks" class="mb-2 font-mono text-sm text-muted">{t('setup.decks')}</h2>
    <ul role="list" aria-labelledby="decks">
      {#each presets as deck (deck.id)}
        <li class={DECK_ROW}>
          {@render deckLabel(deck)}
        </li>
      {/each}
    </ul>
  </section>
{/snippet}

<main class="page-gutter mx-auto flex w-full max-w-[46rem] flex-1 flex-col pt-4 lg:max-w-6xl roomy:pt-10">
  <!-- On a wide screen the decks are beside everything else. The bar stays out of the grid, or it could not stick. -->
  <div class="lg:grid lg:grid-cols-[2fr_3fr] lg:grid-rows-[auto_1fr] lg:gap-x-16">
    <div class="flex flex-col">
      <a href="/" class="link-quiet self-start" onclick={onceArrived}>
        {t('jidatan.back')}
      </a>
      <h1
        bind:this={title}
        tabindex="-1"
        class="mt-4 font-display text-[min(3.75rem,23vw)] leading-none font-medium tracking-tight roomy:text-8xl"
      >
        {t('game.jidatan.title')}
      </h1>
      <ol class="mt-5 list-decimal space-y-1 pl-7 leading-relaxed marker:font-mono marker:text-sm marker:text-muted">
        {#each howTo as key (key)}
          <li class="pl-1 text-pretty">{t(key)}</li>
        {/each}
      </ol>
    </div>

    <div class="mb-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
      {#if presetsFirst}
        {@render presetSection()}
        {@render ownSection()}
      {:else}
        {@render ownSection()}
        {@render presetSection()}
      {/if}
    </div>

    <div class="lg:col-start-1 lg:row-start-2 lg:mt-10">
      <SettingsPanel bind:settings onchange={onsettings} />
    </div>
  </div>

  <div class="mt-6 mb-4 flex flex-wrap gap-x-8">
    <a href="/kredit/" class="link-quiet clear-of-bar" onclick={onceArrived}>{t('setup.credits')}</a>
    <a href="/privasi/" class="link-quiet clear-of-bar" onclick={onceArrived}>{t('setup.privacy')}</a>
  </div>

  <div class="action-bar">
    <div class="action-row">
      <p role="status" class="font-mono text-sm text-pretty">{status}</p>
      <button
        type="button"
        disabled={!settings.named && pickedCards === 0}
        class="btn-main"
        onclick={settings.named ? onnext : onstart}
      >
        {t(settings.named ? 'setup.next' : 'setup.start')}
      </button>
    </div>
  </div>
</main>
