<script lang="ts">
  import { onMount, tick } from 'svelte';
  import UpdateNotice from '../components/UpdateNotice.svelte';
  import { isPreset } from '../core/deck/edit';
  import { previewCards } from '../core/deck/preview';
  import { createRng, randomSeed } from '../core/deck/random';
  import { isLastRound } from '../core/deck/round';
  import type { Deck } from '../core/deck/types';
  import type { Settings } from '../core/settings';
  import { t } from '../i18n';
  import type { InstallOffer } from '../pwa/prompt';
  import { SETTLE_MS } from './settle';
  import SettingsPanel from './SettingsPanel.svelte';

  interface Props {
    decks: readonly Deck[]; // the player's own and the built-in ones
    failed: boolean; // the latest change to an own deck was not saved
    picked: string[]; // deck ids
    pickedDecks: number; // how many decks are picked
    pickedCards: number; // and how many cards they hold together
    settings: Settings;
    returning: boolean; // the player comes back from another screen
    offer: InstallOffer | null; // whether installing can be offered, and how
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
    if (returning) title.focus({ preventScroll: true });
  });

  // The link goes away once the browser's offer is used up. This runs while it is still on the page.
  $effect.pre(() => {
    if (offer !== null) return;
    if (installLink && document.activeElement === installLink) void tick().then(() => createButton.focus());
  });

  const howToAnswer = $derived.by(() => {
    if (settings.sensitivity === 'mati') return 'setup.how.3.mati';
    return settings.tiltMeans === 'nunduk-benar' ? 'setup.how.3' : 'setup.how.3.dongak';
  });
  const howTo = $derived(['setup.how.1', 'setup.how.2', howToAnswer] as const);

  const ownDecks = $derived(decks.filter((deck) => !isPreset(deck)));
  const presets = $derived(decks.filter(isPreset));

  const status = $derived.by(() => {
    if (pickedDecks > 0) return t('setup.total', { decks: pickedDecks, cards: pickedCards });
    return t(settings.named ? 'setup.none.named' : 'setup.none');
  });

  // One seed for as long as the screen is open: the cards shown stay put, and the next visit shows others.
  const seed = randomSeed();

  // The "ubah" of the kept deck shows up where "simpen" was, so the second tap of a double tap would land on it.
  let keeping = false;
  let keptAt = -Infinity;

  /** The button goes away with its row, so the focus moves to the same place on the deck it became. */
  async function keep(round: Deck): Promise<void> {
    if (keeping) return;
    keeping = true;
    const id = await onkeep(round);
    keeping = false;
    if (id === null) return;
    keptAt = performance.now();
    await tick();
    document.getElementById(`deck-${id}-edit`)?.focus();
  }

  function edit(deck: Deck): void {
    if (!keeping && performance.now() - keptAt >= SETTLE_MS) onedit(deck);
  }

  // The cards of an own deck are a secret, so only a built-in one gives any away.
  function sampleLine(deck: Deck): string | null {
    if (isLastRound(deck)) return t('setup.round.note');
    if (!isPreset(deck)) return null;
    const shown = previewCards(deck.cards, createRng(seed));
    const cards = shown.join('\u00a0· '); // the space that does not break keeps a dot off the start of a line
    return shown.length < deck.cards.length ? t('setup.sample.more', { cards }) : cards;
  }
</script>

{#snippet deckLabel(deck: Deck)}
  {const sample = $derived(sampleLine(deck))}
  <label class="group flex min-h-16 min-w-0 flex-1 cursor-pointer items-center gap-4 py-3 has-disabled:cursor-default">
    <!-- The margin keeps a focused row clear of the bar at the bottom, also when that holds the update notice. -->
    <input
      type="checkbox"
      value={deck.id}
      bind:group={picked}
      disabled={deck.cards.length === 0}
      onchange={onpick}
      aria-labelledby="deck-{deck.id}-name"
      aria-describedby={sample ? `deck-${deck.id}-sample` : undefined}
      class="size-5 shrink-0 scroll-mb-40 cursor-pointer accent-cobalt disabled:cursor-default"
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
        <span id="deck-{deck.id}-sample" data-sample class="text-sm leading-snug text-pretty text-muted">
          {sample}
        </span>
      {/if}
    </span>
  </label>
{/snippet}

<main class="page-gutter mx-auto flex w-full max-w-[46rem] flex-1 flex-col pt-4 roomy:pt-10">
  <a href="/" class="link-quiet self-start">
    {t('jidatan.back')}
  </a>
  <h1
    bind:this={title}
    tabindex="-1"
    class="mt-4 font-display text-6xl leading-none font-medium tracking-tight roomy:text-8xl"
  >
    {t('game.jidatan.title')}
  </h1>
  <p class="mt-5 max-w-[36ch] text-lg leading-relaxed text-pretty text-muted">{t('game.jidatan.blurb')}</p>
  <ol class="mt-5 list-decimal space-y-1 pl-7 leading-relaxed marker:font-mono marker:text-sm marker:text-muted">
    {#each howTo as key (key)}
      <li class="pl-1 text-pretty">{t(key)}</li>
    {/each}
  </ol>

  <h2 id="own-decks" class="mt-10 mb-2 font-mono text-sm text-muted">{t('setup.decks.own')}</h2>
  {#if ownDecks.length === 0}
    <p class="leading-relaxed text-pretty text-muted">{t('setup.own.none')}</p>
  {:else}
    <ul role="list" aria-labelledby="own-decks" class="border-b border-hairline">
      {#each ownDecks as deck (deck.id)}
        <li class="flex items-center gap-4 border-t border-hairline">
          {@render deckLabel(deck)}
          <!-- The last round is never edited: the next one overwrites it. -->
          {#if isLastRound(deck)}
            <button
              type="button"
              aria-label={t('setup.round.keep.label', { name: deck.name })}
              class="link-quiet min-w-11 shrink-0 scroll-mb-40 cursor-pointer justify-end"
              onclick={() => keep(deck)}
            >
              {t('setup.round.keep')}
            </button>
          {:else}
            <button
              type="button"
              id="deck-{deck.id}-edit"
              aria-label={t('setup.edit.label', { name: deck.name })}
              class="link-quiet min-w-11 shrink-0 scroll-mb-40 cursor-pointer justify-end"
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
  <button
    bind:this={createButton}
    type="button"
    class="mt-4 min-h-12 scroll-mb-40 cursor-pointer self-start rounded-md border border-ink px-4 font-mono text-sm hover:bg-ink hover:text-paper"
    onclick={oncreate}
  >
    {t('setup.create')}
  </button>
  <button
    type="button"
    class="link-quiet mt-2 min-w-11 scroll-mb-40 cursor-pointer self-start"
    onclick={onreceive}
  >
    {t('setup.receive')}
  </button>
  {#if offer !== null}
    <button
      bind:this={installLink}
      type="button"
      class="link-quiet mt-2 min-w-11 scroll-mb-40 cursor-pointer self-start"
      onclick={oninstall}
    >
      {t('setup.install')}
    </button>
  {/if}

  <h2 id="decks" class="mt-10 mb-2 font-mono text-sm text-muted">{t('setup.decks')}</h2>
  <ul role="list" aria-labelledby="decks" class="mb-8 border-b border-hairline">
    {#each presets as deck (deck.id)}
      <li class="border-t border-hairline">
        {@render deckLabel(deck)}
      </li>
    {/each}
  </ul>

  <SettingsPanel bind:settings onchange={onsettings} />

  <div
    class="sticky bottom-0 mt-auto border-t border-ink bg-paper pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
  >
    <UpdateNotice inline />
    <div class="flex items-center justify-between gap-4">
      <p role="status" class="min-w-0 font-mono text-sm text-pretty">{status}</p>
      <button
        type="button"
        disabled={!settings.named && pickedCards === 0}
        class="min-h-12 shrink-0 cursor-pointer rounded-md bg-cobalt px-8 font-mono font-bold text-paper hover:bg-ink disabled:cursor-default disabled:bg-hairline disabled:text-muted"
        onclick={settings.named ? onnext : onstart}
      >
        {t(settings.named ? 'setup.next' : 'setup.start')}
      </button>
    </div>
  </div>
</main>
