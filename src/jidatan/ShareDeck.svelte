<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import type { Deck } from '../core/deck/types';
  import { pageAddress } from '../device/address';
  import { canDeflate } from '../device/deflate';
  import { canShareLinks, copyText, shareLink } from '../device/hand-out';
  import { t } from '../i18n';
  import { browserLinks } from './devices';
  import type { Pictures } from './pictures';
  import { makeLink, type MadeLink } from './share';

  interface Props {
    deck: Deck; // stays the same while this is open: the editor closes it when the deck changes
    pictures: Pictures;
    onclose: () => void;
  }

  const { deck, pictures, onclose }: Props = $props();

  const sendable = canShareLinks();

  let link = $state.raw<MadeLink | null>(null); // null while it is being made
  const made = $derived(link?.ok ? link : null);
  let outcome = $state<'copied' | 'copy-refused' | 'send-failed' | null>(null); // of the latest tap, when there is something to say

  let panel: HTMLElement;
  let title: HTMLElement;
  let field = $state<HTMLInputElement>();

  let gone = false; // the panel is closed
  onDestroy(() => {
    gone = true;
  });

  onMount(() => {
    title.focus();
    void prepare();
  });

  async function prepare(): Promise<void> {
    const deps = browserLinks((mediaId) => pictures.credit({ kind: 'wiki', mediaId }));
    link = canDeflate() ? await makeLink(deck, pageAddress(), deps) : { ok: false, reason: 'failed' };
  }

  async function send(url: string): Promise<void> {
    // Not held back while an earlier sheet is open: some browsers never tell that it was closed.
    const sent = await shareLink(url);
    if (sent === 'failed') outcome = 'send-failed';
    else if (outcome === 'send-failed') outcome = null;
  }

  async function copy(url: string): Promise<void> {
    outcome = (await copyText(url)) ? 'copied' : 'copy-refused';
    if (outcome === 'copied') return;
    await tick();
    if (gone) return;
    // Someone who went on elsewhere meanwhile stays there. Not every browser focuses a tapped button.
    const at = document.activeElement;
    if (at !== document.body && !panel.contains(at)) return;
    field?.focus();
    field?.select();
  }

  const CLEAR_OF_BAR = 'scroll-mb-40';
  // The same, with room for the notes and the buttons under the title.
  const ROOM_FOR_PANEL = 'scroll-mb-80';
  const LINE = 'mt-2 text-sm leading-relaxed text-pretty';
  const BUTTON = `${CLEAR_OF_BAR} min-h-12 shrink-0 cursor-pointer rounded-md border border-ink px-4 font-mono text-sm enabled:hover:bg-ink enabled:hover:text-paper`;
  const QUIET = `${CLEAR_OF_BAR} min-h-11 min-w-11 shrink-0 cursor-pointer text-left font-mono text-sm text-cobalt underline decoration-1 underline-offset-4 hover:text-ink`;
</script>

<div bind:this={panel} role="group" aria-labelledby="share-title" class="w-full pt-2">
  <h2
    id="share-title"
    bind:this={title}
    tabindex="-1"
    class={[ROOM_FOR_PANEL, 'font-display text-2xl leading-tight font-medium']}
  >
    {t('share.title')}
  </h2>
  <h3 class="mt-3 font-mono text-sm text-muted">{t('share.link.title')}</h3>
  <p class={[LINE, 'text-muted']}>{t('share.link.note')}</p>
  {#if made}
    {#if made.left > 0}
      <p class={LINE}>{t('share.link.left', { n: made.left })}</p>
    {/if}
    {#if made.long}
      <p class={LINE}>{t('share.link.long', { n: made.url.length })}</p>
    {/if}
    <div class="mt-3 flex flex-wrap items-center gap-2">
      {#if sendable}
        <button type="button" class={BUTTON} onclick={() => send(made.url)}>{t('share.link.send')}</button>
      {/if}
      <button type="button" class={BUTTON} onclick={() => copy(made.url)}>{t('share.link.copy')}</button>
    </div>
    {#if outcome === 'send-failed'}
      <p role="alert" class={LINE}>{t('share.link.sendFailed')}</p>
    {:else if outcome === 'copy-refused'}
      <p role="alert" class={LINE}>{t('share.link.manual')}</p>
      <label for="share-link" class="mt-2 block font-mono text-sm text-muted">{t('share.link.field')}</label>
      <input
        id="share-link"
        type="text"
        readonly
        bind:this={field}
        value={made.url}
        class={[CLEAR_OF_BAR, 'mt-2 min-h-12 w-full min-w-0 rounded-md border border-ink bg-card px-3']}
      />
    {/if}
  {:else if link?.ok === false}
    <p role="alert" class={LINE}>{t(link.reason === 'too-long' ? 'share.link.tooLong' : 'share.link.failed')}</p>
  {/if}
  <!-- The live region stays in the page so that filling it gets announced. -->
  <p role="status" class="mt-2 font-mono text-sm">
    {link === null ? t('share.link.preparing') : outcome === 'copied' ? t('share.link.copied') : ''}
  </p>
  <button type="button" class={QUIET} onclick={onclose}>{t('share.close')}</button>
</div>
