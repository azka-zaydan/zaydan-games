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
  import NamedLine from './NamedLine.svelte';

  interface Props {
    session: SessionState;
    credits: readonly Credit[]; // of the pictures that came up, each source once
    writesCards: boolean; // players with names write cards of their own
    round: Deck | null; // where the cards written for this session are, while another round can overwrite them
    keptName: string | null; // the deck they were saved as
    failed: boolean; // a change to an own deck, or the removal of one, is not stored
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

<main class="page-gutter game-column flex flex-1 flex-col pt-6 roomy:pt-16 squat:pt-4">
  <h1
    bind:this={title}
    tabindex="-1"
    class="font-display text-5xl leading-none font-medium tracking-tight roomy:text-6xl squat:text-3xl"
  >
    {t('rekap.title')}
  </h1>

  <!-- On a phone held sideways each number is on one line with its word, so that the first card fits under them. -->
  <dl class="mt-6 grid grid-cols-3 gap-4 roomy:mt-8 squat:mt-3">
    {#each totals as { outcome, count } (outcome)}
      <div data-total={outcome} class="flex flex-col-reverse justify-end gap-2 border-t border-ink pt-3 squat:flex-row-reverse squat:items-baseline squat:pt-2">
        <dt class="font-mono text-sm text-muted">{t(`rekap.${outcome}`)}</dt>
        <dd class="font-display text-6xl leading-none font-medium tracking-tight lining-nums roomy:text-8xl squat:text-3xl">{count}</dd>
      </div>
    {/each}
  </dl>

  {#if players.length > 0}
    <section class="mt-10 squat:mt-4">
      <h2 id="scores" class="mb-2 font-mono text-sm text-muted">{t('rekap.scores')}</h2>
      <ol role="list" aria-labelledby="scores">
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

  <div class="mt-10 mb-8 squat:mt-4">
    {#if session.results.length === 0}
      <p class="text-lg text-muted">{t('rekap.none')}</p>
    {:else}
      <ol role="list">
        {#each session.results as { card, outcome, player }, index (index)}
          <!-- A name is under the card on a phone, and between the card and its outcome where there is room for it. -->
          <li
            class={[
              'grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 border-t border-hairline py-3',
              player !== null && 'sm:grid-cols-[minmax(0,1fr)_auto_auto]',
            ]}
          >
            <span class="col-start-1 row-start-1 font-display text-xl leading-snug font-medium wrap-anywhere">{card.text}</span>
            {#if player !== null}
              <span
                class="col-start-1 row-start-2 font-mono text-sm wrap-anywhere text-muted sm:col-start-2 sm:row-start-1 sm:-mr-2"
              >
                {player}
              </span>
            {/if}
            {@render outcomeWord(outcome)}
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
          <NamedLine line="rekap.round.kept" name={keptName} />
        </p>
      {:else if round !== null}
        <p class="leading-relaxed text-pretty wrap-anywhere"><NamedLine line="rekap.round" name={round.name} /></p>
        <button
          type="button"
          class="btn-line clear-of-bar self-start"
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

  <div class="action-bar">
    <div class="action-row gap-2">
      <button
        type="button"
        class={[
          'btn-main sm:order-last sm:ml-auto',
          // Alone on its row on a phone, unless there are new cards to write: then two rows hold all four buttons.
          // That is also why all but "balik" are narrower there.
          offersNewCards ? 'max-sm:grow max-sm:px-4 max-sm:text-sm' : 'max-sm:basis-full',
        ]}
        onclick={() => onagain('all')}
      >
        {t('rekap.again')}
      </button>
      {#if offersNewCards}
        <button type="button" class="btn-line max-sm:px-3" onclick={onnewcards}>{t('rekap.newCards')}</button>
      {/if}
      {#if hasUnguessed}
        <button type="button" class="btn-line max-sm:px-3" onclick={() => onagain('unguessed')}>{t('rekap.unguessed')}</button>
      {/if}
      <button type="button" class="btn-quiet sm:order-first sm:ml-0" onclick={onback}>{t('rekap.back')}</button>
    </div>
  </div>
</main>
