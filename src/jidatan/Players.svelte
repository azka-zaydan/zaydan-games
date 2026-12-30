<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { PLAYER_NAME_MAX, isBlank, normalizeText } from '../core/deck/validate';
  import { PLAYERS_MAX, addPlayer, enoughPlayers, removePlayer, type PlayerError } from '../core/session/players';
  import type { CardsEach } from '../core/settings';
  import { t } from '../i18n';

  interface Props {
    players: readonly string[]; // in turn order
    hasCards: boolean; // the picked decks hold at least one card
    cardsEach: CardsEach;
    onchange: (players: readonly string[]) => void;
    oncardsEach: (cardsEach: CardsEach) => void;
    onstart: () => void;
    onwrite: () => void; // takes the place of `onstart` while the players write cards
    onback: () => void;
  }

  const { players, hasCards, cardsEach, onchange, oncardsEach, onstart, onwrite, onback }: Props = $props();

  const CARDS_EACH: readonly CardsEach[] = [0, 3, 4, 5];

  const writesCards = $derived(cardsEach > 0);
  const playable = $derived(writesCards || hasCards);

  let draft = $state('');
  let draftError = $state<PlayerError | null>(null);

  let title: HTMLElement;
  let draftInput: HTMLInputElement;

  // Who plays when the main button is pressed now: a typed name joins on the way.
  const joining = $derived.by(() => {
    const added = addPlayer(players, draft);
    return added.ok ? added.players : players;
  });
  const status = $derived.by(() => {
    if (!enoughPlayers(joining)) return t('players.need');
    return playable ? t('players.count', { n: joining.length }) : t('players.noCards');
  });

  // The button that led here is gone, and the focus with it.
  onMount(() => title.focus({ preventScroll: true }));

  /** Whether the typed name is in the list now. */
  function addDraft(): boolean {
    const added = addPlayer(players, draft);
    draftError = added.ok ? null : added.reason;
    if (added.ok) {
      onchange(added.players);
      draft = '';
    }
    return added.ok;
  }

  function add(): void {
    addDraft();
    draftInput.focus();
  }

  async function remove(name: string): Promise<void> {
    const at = players.indexOf(name);
    onchange(removePlayer(players, name));
    await tick();
    // The next name has moved into the place of the removed one.
    const neighbour = document.getElementById(`remove-${Math.min(at, players.length - 1)}`);
    (neighbour ?? draftInput).focus();
  }

  function goOn(): void {
    // A name typed without Enter plays too, or the reason why not keeps this screen open.
    if (!isBlank(normalizeText(draft)) && !addDraft()) {
      draftInput.focus();
      return;
    }
    if (writesCards) onwrite();
    else onstart();
  }

  // Keeps a focused control clear of the bar at the bottom.
  const CLEAR_OF_BAR = 'scroll-mb-28';
</script>

<main class="page-gutter mx-auto flex w-full max-w-[46rem] flex-1 flex-col pt-4 roomy:pt-10">
  <button type="button" class="link-quiet min-w-11 cursor-pointer self-start" onclick={onback}>
    {t('players.back')}
  </button>
  <h1
    id="players"
    bind:this={title}
    tabindex="-1"
    class="mt-4 font-display text-5xl leading-none font-medium tracking-tight text-balance roomy:text-6xl"
  >
    {t('players.title')}
  </h1>

  <form
    class="mt-8"
    onsubmit={(event) => {
      event.preventDefault();
      add();
    }}
  >
    <label for="player" class="font-mono text-sm text-muted">{t('players.add')}</label>
    <div class="mt-2 flex gap-2">
      <input
        id="player"
        type="text"
        autocomplete="off"
        bind:this={draftInput}
        bind:value={draft}
        oninput={() => (draftError = null)}
        aria-invalid={draftError !== null}
        aria-describedby={draftError === null ? undefined : 'player-error'}
        class={[CLEAR_OF_BAR, 'min-h-12 w-full min-w-0 rounded-md border border-ink bg-card px-3']}
      />
      <button
        type="submit"
        class={[
          CLEAR_OF_BAR,
          'min-h-12 shrink-0 cursor-pointer rounded-md border border-ink px-4 font-mono text-sm hover:bg-ink hover:text-paper',
        ]}
      >
        {t('players.add.button')}
      </button>
    </div>
    {#if draftError !== null}
      <p id="player-error" role="alert" class="mt-2 text-sm leading-relaxed text-pretty">
        {t(`players.error.${draftError}`, { max: draftError === 'full' ? PLAYERS_MAX : PLAYER_NAME_MAX })}
      </p>
    {/if}
  </form>

  <div class="mt-8">
    {#if players.length > 0}
      <ol role="list" aria-labelledby="players" class="mb-3 border-b border-hairline">
        {#each players as name, index (name)}
          <li class="flex items-center justify-between gap-4 border-t border-hairline py-2">
            <span class="min-w-0 font-display text-xl leading-snug font-medium wrap-anywhere">{name}</span>
            <button
              id="remove-{index}"
              type="button"
              aria-label={t('players.remove', { name })}
              class={['link-quiet min-w-11 shrink-0 cursor-pointer justify-end', CLEAR_OF_BAR]}
              onclick={() => void remove(name)}
            >
              {t('players.remove.button')}
            </button>
          </li>
        {/each}
      </ol>
    {/if}
    <p class="text-sm leading-relaxed text-pretty text-muted">{t('players.order')}</p>
  </div>

  <fieldset class="mt-8 mb-8 min-w-0" aria-describedby="cards-each-help">
    <legend class="font-mono text-sm text-muted">{t('players.cards')}</legend>
    <div class="mt-1 grid grid-cols-2 gap-x-6 sm:flex sm:flex-wrap">
      {#each CARDS_EACH as n (n)}
        <label
          class="flex min-h-11 cursor-pointer items-center gap-3 decoration-1 underline-offset-4 hover:underline has-checked:text-cobalt"
        >
          <input
            type="radio"
            name="cards-each"
            value={n}
            checked={cardsEach === n}
            onchange={() => oncardsEach(n)}
            class={[CLEAR_OF_BAR, 'size-5 shrink-0 cursor-pointer accent-cobalt']}
          />
          {n === 0 ? t('players.cards.none') : t('players.cards.value', { n })}
        </label>
      {/each}
    </div>
    <p id="cards-each-help" class="max-w-[60ch] text-sm leading-relaxed text-pretty text-muted">
      {t('players.cards.help')}
    </p>
  </fieldset>

  <div
    class="sticky bottom-0 mt-auto flex items-center justify-between gap-4 border-t border-ink bg-paper pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
  >
    <p role="status" class="min-w-0 font-mono text-sm text-pretty">{status}</p>
    <button
      type="button"
      disabled={!enoughPlayers(joining) || !playable}
      class="min-h-12 shrink-0 cursor-pointer rounded-md bg-cobalt px-8 font-mono font-bold text-paper hover:bg-ink disabled:cursor-default disabled:bg-hairline disabled:text-muted"
      onclick={goOn}
    >
      {t(writesCards ? 'setup.next' : 'setup.start')}
    </button>
  </div>
</main>
