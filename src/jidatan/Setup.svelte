<script lang="ts">
  import type { Deck } from '../core/deck/types';
  import { t } from '../i18n';

  interface Props {
    decks: readonly Deck[];
    picked: string[]; // deck ids
    onstart: () => void;
  }

  let { decks, picked = $bindable(), onstart }: Props = $props();

  const pickedDecks = $derived(decks.filter((deck) => picked.includes(deck.id)));
  const cardCount = $derived(pickedDecks.reduce((sum, deck) => sum + deck.cards.length, 0));
</script>

<main class="page-gutter mx-auto flex w-full max-w-[46rem] flex-1 flex-col pt-4 roomy:pt-10">
  <a
    href="/"
    class="inline-flex min-h-11 items-center self-start font-mono text-sm text-cobalt underline decoration-1 underline-offset-4 hover:text-ink"
  >
    {t('jidatan.back')}
  </a>
  <h1 class="mt-4 font-display text-6xl leading-none font-medium tracking-tight roomy:text-8xl">
    {t('game.jidatan.title')}
  </h1>
  <p class="mt-5 max-w-[36ch] text-lg leading-relaxed text-pretty text-muted">{t('game.jidatan.blurb')}</p>

  <h2 id="decks" class="mt-10 mb-2 font-mono text-sm text-muted">{t('setup.decks')}</h2>
  <ul role="list" aria-labelledby="decks" class="mb-8 border-b border-hairline">
    {#each decks as deck (deck.id)}
      <li class="border-t border-hairline">
        <label class="group flex min-h-16 cursor-pointer items-center gap-4 py-3">
          <!-- The margin keeps a focused row clear of the bar at the bottom. -->
          <input
            type="checkbox"
            value={deck.id}
            bind:group={picked}
            class="size-5 shrink-0 scroll-my-28 cursor-pointer accent-cobalt"
          />
          <span class="flex flex-1 flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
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
        </label>
      </li>
    {/each}
  </ul>

  <div
    class="sticky bottom-0 mt-auto flex items-center justify-between gap-4 border-t border-ink bg-paper pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
  >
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
</main>
