<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import { isBlank, normalizeText } from '../core/deck/validate';
  import type { Candidate } from '../core/media/wiki';
  import { t } from '../i18n';
  import { browserWiki } from './devices';
  import { findPictures, type WikiError } from './wiki';

  interface Props {
    idPrefix: string; // tells the ids of two searches on one screen apart
    text: string; // what the query starts out as
    busy: boolean; // the chosen picture is being prepared
    onpick: (candidate: Candidate) => void;
    onclose: () => void;
  }

  const { idPrefix, text, busy, onpick, onclose }: Props = $props();

  let query = $state(untrack(() => text));
  let loading = $state(false);
  let error = $state<WikiError | null>(null);
  // Raw, since storage cannot copy a proxy and the credit goes there as it is.
  let candidates = $state.raw<Candidate[] | null>(null); // null before a search has come back

  let queryInput: HTMLInputElement;
  let submitButton: HTMLButtonElement;
  let statusLine: HTMLElement;

  // Nobody is waiting for the replies any more.
  const leaving = new AbortController();
  onDestroy(() => leaving.abort());

  async function search(): Promise<void> {
    if (loading || busy) return;
    if (isBlank(normalizeText(query))) {
      queryInput.focus();
      return;
    }
    const held = document.activeElement === submitButton;
    loading = true;
    error = null;
    candidates = null;
    const finding = findPictures(query, browserWiki(leaving.signal));
    await tick();
    // The button loses the focus when it is disabled, so the line about the wait holds it in the meantime.
    if (held) statusLine.focus({ preventScroll: true });
    const found = await finding;
    if (leaving.signal.aborted) return;
    loading = false;
    if (found.ok) candidates = found.candidates;
    else error = found.reason;
    await tick();
    if (held && document.activeElement === statusLine) submitButton.focus({ preventScroll: true });
  }

  /** Takes out a picture that does not load. */
  function leaveOut(candidate: Candidate, image: Element): void {
    if (image.parentElement === document.activeElement) queryInput.focus();
    candidates = candidates?.filter((other) => other !== candidate) ?? null;
  }

  const CLEAR_OF_BAR = 'scroll-mb-40';
</script>

<form
  class="mt-2"
  onsubmit={(event) => {
    event.preventDefault();
    void search();
  }}
>
  <label for="{idPrefix}-wiki-query" class="font-mono text-sm text-muted">{t('wiki.query')}</label>
  <div class="mt-2 flex gap-2">
    <input
      id="{idPrefix}-wiki-query"
      type="text"
      autocomplete="off"
      bind:this={queryInput}
      bind:value={query}
      aria-describedby="{idPrefix}-wiki-source"
      class={[CLEAR_OF_BAR, 'min-h-12 w-full min-w-0 rounded-md border border-ink bg-card px-3 placeholder:text-muted']}
    />
    <button
      type="submit"
      disabled={loading || busy}
      class={[
        CLEAR_OF_BAR,
        'min-h-12 shrink-0 cursor-pointer rounded-md border border-ink px-4 font-mono text-sm enabled:hover:bg-ink enabled:hover:text-paper disabled:cursor-default disabled:border-hairline disabled:text-muted',
      ]}
      bind:this={submitButton}
    >
      {t('wiki.search')}
    </button>
    <button
      type="button"
      disabled={busy}
      class={[
        CLEAR_OF_BAR,
        'min-h-11 min-w-11 shrink-0 cursor-pointer font-mono text-sm text-cobalt underline decoration-1 underline-offset-4 hover:text-ink disabled:cursor-default disabled:text-muted disabled:no-underline',
      ]}
      onclick={onclose}
    >
      {t('wiki.close')}
    </button>
  </div>
  <p id="{idPrefix}-wiki-source" class="mt-2 text-sm leading-relaxed text-pretty text-muted">{t('wiki.source')}</p>
</form>
<!-- The live region stays in the page so that filling it gets announced. -->
<p bind:this={statusLine} role="status" tabindex="-1" class="font-mono text-sm">
  {#if loading}{t('wiki.loading')}{:else if candidates?.length === 0}{t('wiki.none')}{/if}
</p>
{#if error !== null}
  <p role="alert" class="mt-2 text-sm leading-relaxed text-pretty">{t(`wiki.${error}`)}</p>
{/if}
{#if candidates !== null && candidates.length > 0}
  <ul role="list" class="mt-2 border-b border-hairline">
    {#each candidates as candidate (candidate.credit.source)}
      <li class="border-t border-hairline">
        <button
          type="button"
          disabled={busy}
          aria-label={t('wiki.pick', { title: candidate.title })}
          class={[
            CLEAR_OF_BAR,
            'flex min-h-11 w-full cursor-pointer items-center gap-3 py-2 text-left decoration-1 underline-offset-4 enabled:hover:underline disabled:cursor-default disabled:text-muted',
          ]}
          onclick={() => onpick(candidate)}
        >
          <img
            src={candidate.thumb}
            alt=""
            class="size-20 shrink-0 rounded-md object-cover"
            onerror={(event) => leaveOut(candidate, event.currentTarget)}
          />
          <span class="min-w-0 wrap-anywhere">{candidate.title}</span>
        </button>
      </li>
    {/each}
  </ul>
{/if}
