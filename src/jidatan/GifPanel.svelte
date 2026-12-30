<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import type { GifProvider } from '../core/deck/types';
  import { isBlank, normalizeText } from '../core/deck/validate';
  import type { Clip } from '../core/media/gif';
  import { t } from '../i18n';
  import type { GifError, Gifs } from './gifs';
  import GiphyMark from './GiphyMark.svelte';

  interface Props {
    idPrefix: string; // tells the ids of two searches on one screen apart
    gifs: Gifs;
    provider: GifProvider; // where this one searches
    onpick: (clip: Clip) => void;
    onclose: () => void;
  }

  /** The results so far, and what the next page is asked for with. */
  interface Results {
    query: string;
    page: number; // the last one that came in
    clips: readonly Clip[];
    empty: boolean; // the answers had none, unlike when their images did not load
    more: boolean;
  }

  const { idPrefix, gifs, provider, onpick, onclose }: Props = $props();

  let query = $state(''); // not the text of the card, which would hide the placeholder that names the provider
  let loading = $state(false);
  let error = $state<GifError | null>(null);
  let results = $state.raw<Results | null>(null); // null before a search has come back

  // Nothing is left to pick when no image loads, which is no word on what the provider has.
  const allLeftOut = $derived(results !== null && results.clips.length === 0 && !results.empty);
  const problem = $derived(error ?? (allLeftOut && !loading ? 'failed' : null));

  let queryInput: HTMLInputElement;
  let submitButton: HTMLButtonElement;
  let moreButton = $state<HTMLButtonElement>();
  let statusLine: HTMLElement;

  let gone = false; // nobody is waiting for the answers any more
  onDestroy(() => {
    gone = true;
  });

  /** One page of results; null when there is nothing to show for it, with the reason on the screen. */
  async function ask(words: string, page: number, pressed: Element | undefined) {
    const held = document.activeElement === pressed;
    loading = true;
    error = null;
    const searching = gifs.search(provider, words, page);
    await tick();
    // The button loses the focus when it is disabled, so the line about the wait holds it in the meantime.
    if (held) statusLine.focus({ preventScroll: true });
    const answer = await searching;
    if (gone) return null;
    loading = false;
    if (answer.ok) return answer;
    error = answer.reason;
    return null;
  }

  async function search(): Promise<void> {
    if (loading) return;
    if (isBlank(normalizeText(query))) {
      queryInput.focus();
      return;
    }
    results = null;
    const words = query;
    const answer = await ask(words, 1, submitButton);
    if (gone) return;
    if (answer) {
      const { clips, more } = answer;
      results = { query: words, page: 1, clips, empty: clips.length === 0, more };
    }
    await tick();
    if (document.activeElement === statusLine) submitButton.focus({ preventScroll: true });
  }

  async function showMore(): Promise<void> {
    if (loading || results === null) return;
    const { query: words, page } = results;
    const answer = await ask(words, page + 1, moreButton);
    if (gone) return;
    let first: Clip | undefined; // of the new ones
    if (answer) {
      // Images that did not load may have been taken out meanwhile.
      const before = results.clips;
      const shown = new Set(before.map(({ id }) => id));
      const added = answer.clips.filter(({ id }) => !shown.has(id)); // pages can overlap
      first = added[0];
      results = {
        query: words,
        page: page + 1,
        clips: [...before, ...added],
        empty: results.empty && answer.clips.length === 0,
        more: answer.more,
      };
    }
    await tick();
    // Someone who went elsewhere during the wait stays there. Not every browser focuses a tapped button.
    const at = document.activeElement;
    if (at !== statusLine && at !== document.body) return;
    const next = first ? document.getElementById(itemId(first)) : moreButton;
    (next ?? queryInput).focus();
  }

  /** Takes out a GIF whose image does not load. */
  function leaveOut(clip: Clip, image: Element): void {
    if (results === null) return;
    if (image.parentElement === document.activeElement) queryInput.focus();
    results = { ...results, clips: results.clips.filter((other) => other !== clip) };
  }

  function itemId(clip: Clip): string {
    return `${idPrefix}-gif-${clip.id}`;
  }

  const CLEAR_OF_BAR = 'scroll-mb-40';
  const QUIET = `${CLEAR_OF_BAR} min-h-11 min-w-11 shrink-0 cursor-pointer font-mono text-sm text-cobalt underline decoration-1 underline-offset-4 hover:text-ink disabled:cursor-default disabled:text-muted disabled:no-underline`;
</script>

<form
  class="mt-2"
  onsubmit={(event) => {
    event.preventDefault();
    void search();
  }}
>
  <label for="{idPrefix}-gif-query" class="font-mono text-sm text-muted">{t('gif.query')}</label>
  <div class="mt-2 flex gap-2">
    <input
      id="{idPrefix}-gif-query"
      type="text"
      autocomplete="off"
      placeholder={t(`gif.placeholder.${provider}`)}
      bind:this={queryInput}
      bind:value={query}
      aria-describedby="{idPrefix}-gif-source"
      class={[CLEAR_OF_BAR, 'min-h-12 w-full min-w-0 rounded-md border border-ink bg-card px-3 placeholder:text-muted']}
    />
    <button
      type="submit"
      disabled={loading}
      class={[
        CLEAR_OF_BAR,
        'min-h-12 shrink-0 cursor-pointer rounded-md border border-ink px-4 font-mono text-sm enabled:hover:bg-ink enabled:hover:text-paper disabled:cursor-default disabled:border-hairline disabled:text-muted',
      ]}
      bind:this={submitButton}
    >
      {t('gif.search')}
    </button>
  </div>
  <p id="{idPrefix}-gif-source" class="mt-2 text-sm leading-relaxed text-pretty text-muted">
    {t('gif.source', { provider: t(`gif.provider.${provider}`) })}
  </p>
  <button type="button" class={QUIET} onclick={onclose}>{t('gif.close')}</button>
</form>
{#if provider === 'giphy'}
  <GiphyMark on="light" class="my-3 w-40" />
{:else}
  <p class="my-3 font-mono text-sm text-muted">{t('gif.klipy.mark')}</p>
{/if}
{#if results !== null && results.clips.length > 0}
  <ul role="list" class="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
    {#each results.clips as clip (clip.id)}
      <li>
        <button
          id={itemId(clip)}
          type="button"
          aria-label={clip.title === '' ? t('gif.pick.untitled') : t('gif.pick', { title: clip.title })}
          class={[CLEAR_OF_BAR, 'block aspect-square w-full cursor-pointer disabled:cursor-default']}
          onclick={() => onpick(clip)}
        >
          <img
            src={clip.preview}
            alt=""
            loading="lazy"
            class="size-full rounded-md object-cover"
            onerror={(event) => leaveOut(clip, event.currentTarget)}
          />
        </button>
      </li>
    {/each}
  </ul>
{/if}
<!-- Between the results and the button for more, so that it is in sight for both. The live region stays in the
     page so that filling it gets announced. -->
<p bind:this={statusLine} role="status" tabindex="-1" class="font-mono text-sm">
  {#if loading}{t('gif.loading')}{:else if results?.empty}{t('gif.none')}{/if}
</p>
{#if problem !== null}
  <p role="alert" class="mt-2 text-sm leading-relaxed text-pretty">{t(`gif.${problem}`)}</p>
{/if}
{#if results?.more}
  <button type="button" disabled={loading} class={QUIET} bind:this={moreButton} onclick={showMore}>
    {t('gif.more')}
  </button>
{/if}
