<script lang="ts">
  import { onMount } from 'svelte';
  import type { Deck } from '../core/deck/types';
  import type { Credit } from '../core/media/types';
  import { shownProviders, unseenCount } from '../core/play/view';
  import { unguessed, type SessionState } from '../core/session/machine';
  import { scoreboard, tally, type Outcome } from '../core/session/results';
  import { t } from '../i18n';
  import CreditLine from './CreditLine.svelte';
  import GiphyMark from './GiphyMark.svelte';

  interface Props {
    session: SessionState;
    credits: readonly Credit[]; // of the pictures that came up, each source once
    writesCards: boolean; // players with names write cards of their own
    round: Deck | null; // where the cards written for this session are, while another round can overwrite them
    keptName: string | null; // the deck they were saved as
    failed: boolean; // the latest change to an own deck was not saved
    onkeep: () => void;
    onagain: (which: 'all' | 'unguessed') => void;
    onnewcards: () => void;
    onback: () => void;
  }

  const { session, credits, writesCards, round, keptName, failed, onagain, onnewcards, onback, onkeep }: Props =
    $props();

  let title: HTMLElement;
  let keptLine = $state<HTMLElement>();

  // The stage is gone, and the focus with it.
  onMount(() => title.focus({ preventScroll: true }));

  let asked = false; // the player tapped "simpen" on this screen

  // The button goes away once the round is kept, so the focus moves to the line that takes its place.
  $effect(() => {
    if (!keptLine || !asked) return;
    asked = false;
    keptLine.focus();
  });

  function keep(): void {
    asked = true;
    onkeep();
  }

  const totals = $derived.by(() => {
    const { benar, lewat, waktuAbis } = tally(session.results);
    return [
      { outcome: 'benar', count: benar },
      { outcome: 'lewat', count: lewat },
      { outcome: 'waktu-abis', count: waktuAbis },
    ] as const;
  });
  const players = $derived(session.config.players);
  const scores = $derived(scoreboard(session.results, players));
  const unseen = $derived(unseenCount(session));
  const providers = $derived(shownProviders(session));
  const providerNames = $derived(
    providers.map((provider) => t(`gif.provider.${provider}`)).join(` ${t('rekap.gifs.and')} `),
  );
  const offersNewCards = $derived(players.length > 0 && writesCards);
  const hasUnguessed = $derived(unguessed(session).length > 0);
</script>

{#snippet outcomeWord(outcome: Outcome)}
  <span class={['shrink-0 font-mono text-sm', outcome === 'benar' ? 'font-bold text-cobalt' : 'text-muted']}>
    {t(`rekap.${outcome}`)}
  </span>
{/snippet}

<main class="page-gutter mx-auto flex w-full max-w-[46rem] flex-1 flex-col pt-6 roomy:pt-16">
  <h1
    bind:this={title}
    tabindex="-1"
    class="font-display text-5xl leading-none font-medium tracking-tight roomy:text-6xl"
  >
    {t('rekap.title')}
  </h1>

  <dl class="mt-6 grid grid-cols-3 gap-4 roomy:mt-8">
    {#each totals as { outcome, count } (outcome)}
      <div data-total={outcome} class="flex flex-col-reverse justify-end gap-2 border-t border-ink pt-3">
        <dt class="font-mono text-sm text-muted">{t(`rekap.${outcome}`)}</dt>
        <dd class="font-display text-6xl leading-none font-medium tracking-tight lining-nums roomy:text-8xl">{count}</dd>
      </div>
    {/each}
  </dl>

  {#if players.length > 0}
    <section class="mt-10">
      <h2 id="scores" class="mb-2 font-mono text-sm text-muted">{t('rekap.scores')}</h2>
      <ol role="list" aria-labelledby="scores" class="border-b border-hairline">
        {#each scores as { player, tally: score } (player)}
          <li class="flex items-baseline justify-between gap-6 border-t border-hairline py-3">
            <span class="min-w-0 font-display text-xl leading-snug font-medium wrap-anywhere">{player}</span>
            <span class="flex shrink-0 flex-col items-end gap-1 font-mono text-sm">
              <span>{t('rekap.score', { n: score.benar })}</span>
              {#if score.lewat > 0 || score.waktuAbis > 0}
                <span class="flex flex-col items-end gap-x-4 gap-y-1 text-muted sm:flex-row">
                  {#if score.lewat > 0}
                    <span>{t('rekap.score.lewat', { n: score.lewat })}</span>
                  {/if}
                  {#if score.waktuAbis > 0}
                    <span>{t('rekap.score.waktu-abis', { n: score.waktuAbis })}</span>
                  {/if}
                </span>
              {/if}
            </span>
          </li>
        {/each}
      </ol>
    </section>
  {/if}

  <div class="mt-10 mb-8">
    {#if session.results.length === 0}
      <p class="text-lg text-muted">{t('rekap.none')}</p>
    {:else}
      <ol role="list" class="border-b border-hairline">
        {#each session.results as { card, outcome, player }, index (index)}
          <li class="flex items-baseline justify-between gap-6 border-t border-hairline py-3">
            <span class="min-w-0 font-display text-xl leading-snug font-medium wrap-anywhere">{card.text}</span>
            {#if player === null}
              {@render outcomeWord(outcome)}
            {:else}
              <span class="flex max-w-2/5 shrink-0 flex-col items-end gap-x-4 sm:max-w-1/2 sm:flex-row sm:items-baseline">
                <span class="text-right font-mono text-sm wrap-anywhere text-muted">{player}</span>
                {@render outcomeWord(outcome)}
              </span>
            {/if}
          </li>
        {/each}
      </ol>
    {/if}
    {#if unseen > 0}
      <p class="mt-4 font-mono text-sm text-muted">{t('rekap.unseen', { n: unseen })}</p>
    {/if}
  </div>

  {#if credits.length > 0}
    <section class="mb-8">
      <h2 id="credits" class="font-mono text-sm text-muted">{t('rekap.credits')}</h2>
      <ul role="list" aria-labelledby="credits">
        {#each credits as credit (credit.source)}
          <li><CreditLine {credit} /></li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if providers.length > 0}
    <div class="mb-8 flex flex-wrap items-center gap-x-4 gap-y-3">
      <p class="font-mono text-sm text-muted">{t('rekap.gifs', { providers: providerNames })}</p>
      {#if providers.includes('giphy')}
        <GiphyMark on="light" class="w-40" />
      {/if}
    </div>
  {/if}

  {#if keptName !== null || round !== null || failed}
    <div class="mb-8 flex flex-col gap-3">
      {#if keptName !== null}
        <p bind:this={keptLine} role="status" tabindex="-1" class="leading-relaxed text-pretty wrap-anywhere">
          {t('rekap.round.kept', { name: keptName })}
        </p>
      {:else if round !== null}
        <p class="leading-relaxed text-pretty wrap-anywhere">{t('rekap.round', { name: round.name })}</p>
        <button
          type="button"
          class="min-h-12 cursor-pointer self-start rounded-md border border-ink px-3 sm:px-4 font-mono text-sm hover:bg-ink hover:text-paper"
          onclick={keep}
        >
          {t('rekap.round.keep')}
        </button>
      {/if}
      {#if failed}
        <p role="alert" class="text-sm leading-relaxed text-pretty">{t('setup.own.failed')}</p>
      {/if}
    </div>
  {/if}

  <div
    class="sticky bottom-0 mt-auto flex flex-wrap items-center gap-2 border-t border-ink bg-paper pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
  >
    <button
      type="button"
      class={[
        'min-h-12 cursor-pointer rounded-md bg-cobalt px-4 font-mono text-sm font-bold text-paper hover:bg-ink',
        // Alone on its row on a phone, unless there are new cards to write: then two rows hold all four buttons.
        offersNewCards ? 'max-sm:grow' : 'max-sm:basis-full',
      ]}
      onclick={() => onagain('all')}
    >
      {t('rekap.again')}
    </button>
    {#if offersNewCards}
      <button
        type="button"
        class="min-h-12 cursor-pointer rounded-md border border-ink px-3 sm:px-4 font-mono text-sm hover:bg-ink hover:text-paper"
        onclick={onnewcards}
      >
        {t('rekap.newCards')}
      </button>
    {/if}
    {#if hasUnguessed}
      <button
        type="button"
        class="min-h-12 cursor-pointer rounded-md border border-ink px-3 sm:px-4 font-mono text-sm hover:bg-ink hover:text-paper"
        onclick={() => onagain('unguessed')}
      >
        {t('rekap.unguessed')}
      </button>
    {/if}
    <button
      type="button"
      class="ml-auto min-h-11 min-w-11 cursor-pointer font-mono text-sm text-cobalt underline decoration-1 underline-offset-4 hover:text-ink"
      onclick={onback}
    >
      {t('rekap.back')}
    </button>
  </div>
</main>
