<script lang="ts">
  import { onMount } from 'svelte';
  import UpdateNotice from '../components/UpdateNotice.svelte';
  import { previewCards } from '../core/deck/preview';
  import { createRng, randomSeed } from '../core/deck/random';
  import type { Deck } from '../core/deck/types';
  import type { Settings } from '../core/settings';
  import { t } from '../i18n';
  import SettingsPanel from './SettingsPanel.svelte';

  interface Props {
    decks: readonly Deck[];
    picked: string[]; // deck ids
    settings: Settings;
    returning: boolean; // the player comes back from a session
    onpick: () => void; // the player changed `picked`
    onsettings: () => void; // the player changed `settings`
    onstart: () => void;
  }

  let { decks, picked = $bindable(), settings = $bindable(), returning, onpick, onsettings, onstart }: Props = $props();

  let title: HTMLElement;

  // The button that led here is gone, and the focus with it. A first visit starts where the browser starts.
  onMount(() => {
    if (returning) title.focus({ preventScroll: true });
  });

  const howToAnswer = $derived.by(() => {
    if (settings.sensitivity === 'mati') return 'setup.how.3.mati';
    return settings.tiltMeans === 'nunduk-benar' ? 'setup.how.3' : 'setup.how.3.dongak';
  });
  const howTo = $derived(['setup.how.1', 'setup.how.2', howToAnswer] as const);

  const pickedDecks = $derived(decks.filter((deck) => picked.includes(deck.id)));
  const cardCount = $derived(pickedDecks.reduce((sum, deck) => sum + deck.cards.length, 0));

  // One seed for as long as the screen is open: the cards shown stay put, and the next visit shows others.
  const seed = randomSeed();

  function sampleLine(deck: Deck): string {
    const shown = previewCards(deck.cards, createRng(seed));
    const cards = shown.join('\u00a0· '); // the space that does not break keeps a dot off the start of a line
    return shown.length < deck.cards.length ? t('setup.sample.more', { cards }) : cards;
  }
</script>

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

  <h2 id="decks" class="mt-10 mb-2 font-mono text-sm text-muted">{t('setup.decks')}</h2>
  <ul role="list" aria-labelledby="decks" class="mb-8 border-b border-hairline">
    {#each decks as deck (deck.id)}
      {const sample = $derived(sampleLine(deck))}
      <li class="border-t border-hairline">
        <label class="group flex min-h-16 cursor-pointer items-center gap-4 py-3">
          <!-- The margin keeps a focused row clear of the bar at the bottom, also when that holds the update notice. -->
          <input
            type="checkbox"
            value={deck.id}
            bind:group={picked}
            onchange={onpick}
            aria-labelledby="deck-{deck.id}-name"
            aria-describedby={sample ? `deck-${deck.id}-sample` : undefined}
            class="size-5 shrink-0 scroll-mb-40 cursor-pointer accent-cobalt"
          />
          <span class="flex min-w-0 flex-1 flex-col gap-1">
            <span
              id="deck-{deck.id}-name"
              class="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
            >
              <span
                class="font-display text-2xl leading-tight font-medium group-hover:text-cobalt group-has-checked:text-cobalt"
              >
                {deck.name}
              </span>
              <span class="flex gap-4 font-mono text-sm text-muted">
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
      </li>
    {/each}
  </ul>

  <SettingsPanel bind:settings onchange={onsettings} />

  <div
    class="sticky bottom-0 mt-auto border-t border-ink bg-paper pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
  >
    <UpdateNotice inline />
    <div class="flex items-center justify-between gap-4">
      <p role="status" class="font-mono text-sm">
        {picked.length === 0 ? t('setup.none') : t('setup.total', { decks: pickedDecks.length, cards: cardCount })}
      </p>
      <button
        type="button"
        disabled={pickedDecks.length === 0}
        class="min-h-12 cursor-pointer rounded-md bg-cobalt px-8 font-mono font-bold text-paper hover:bg-ink disabled:cursor-default disabled:bg-hairline disabled:text-muted"
        onclick={onstart}
      >
        {t('setup.start')}
      </button>
    </div>
  </div>
</main>
