<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import type { Deck } from '../core/deck/types';
  import { mediaIds } from '../core/media/refs';
  import { pageAddress } from '../device/address';
  import { canDeflate } from '../device/deflate';
  import { movedOn } from '../device/focus';
  import {
    canShareLinks,
    copyText,
    downloadFile,
    fileWays,
    keepPart,
    makeFile,
    shareFile,
    shareLink,
    type FileWay,
  } from '../device/hand-out';
  import { t, type MessageKey } from '../i18n';
  import { writeDeckFile, type WrittenFile } from './deck-archive';
  import { browserLinks } from './devices';
  import { sizeName } from './names';
  import type { MediaStore } from './pictures';
  import { settleGate } from './settle';
  import { makeLink, type MadeLink } from './share';

  interface Props {
    deck: Deck; // stays the same while this is open: the editor closes it when the deck changes
    loadMedia: MediaStore['load'];
    onclose: () => void;
  }

  const { deck, loadMedia, onclose }: Props = $props();

  const LINK_FAILURES: Record<Extract<MadeLink, { ok: false }>['reason'], MessageKey> = {
    'too-long': 'share.link.tooLong',
    empty: 'share.empty',
    failed: 'share.link.failed',
  };
  const FILE_FAILURES: Record<Extract<WrittenFile<Blob>, { ok: false }>['reason'], MessageKey> = {
    'too-big': 'share.file.tooBig',
    empty: 'share.empty',
    failed: 'share.file.failed',
  };

  const sendable = canShareLinks();

  let link = $state.raw<MadeLink | null>(null); // null while it is being made
  const made = $derived(link?.ok ? link : null);
  let outcome = $state<'copied' | 'send-failed' | null>(null); // of the latest tap, when there is something to say
  let byHand = $state(false); // the browser refused to copy, so the link stays there to be copied by hand

  /** What became of "siapin file". Goes with the panel, and the file with it. */
  type FileState =
    | { ok: null; done: number; total: number } // it is being made
    | { ok: true; file: File; left: number; merged: number }
    | Extract<WrittenFile<Blob>, { ok: false }>;

  const ways = fileWays();

  let file = $state.raw<FileState | null>(null); // null until it is asked for
  const ready = $derived(file?.ok ? file : null);
  const fileButtons = settleGate(() => performance.now()); // they come up where "siapin file" was
  let fileOutcome = $state<'downloaded' | 'send-failed' | null>(null); // as `outcome`, for the file
  // A line that is up already is not announced again, so each failed send draws its line anew.
  let linkFailures = $state(0);
  let fileFailures = $state(0);

  let title: HTMLElement;
  let fileTitle: HTMLElement;
  let field = $state<HTMLInputElement>();

  let gone = false; // the panel is closed
  onDestroy(() => {
    gone = true;
  });

  onMount(() => {
    title.focus();
    void prepare();
  });

  /** A stored picture; rejects once the panel is closed, so that nothing more is read for what nobody waits for. */
  async function load(mediaId: string): ReturnType<MediaStore['load']> {
    if (gone) throw new Error('closed');
    return loadMedia(mediaId);
  }

  async function prepare(): Promise<void> {
    const deps = browserLinks(async (mediaId) => (await load(mediaId))?.credit ?? null);
    link = canDeflate() ? await makeLink(deck, pageAddress(), deps) : { ok: false, reason: 'failed' };
  }

  async function send(url: string): Promise<void> {
    // Not held back while an earlier sheet is open: some browsers never tell that it was closed.
    const sent = await shareLink(url);
    if (sent === 'failed') {
      outcome = 'send-failed';
      linkFailures += 1;
    } else if (outcome === 'send-failed') outcome = null;
  }

  async function copy(url: string): Promise<void> {
    const from = document.activeElement; // not always the tapped button: some browsers do not focus it
    const copied = await copyText(url);
    outcome = copied ? 'copied' : null;
    byHand = !copied;
    if (copied) return;
    await tick();
    // Someone who went on elsewhere meanwhile stays there.
    if (gone || movedOn(from)) return;
    field?.focus();
    field?.select();
  }

  async function prepareFile(): Promise<void> {
    file = { ok: null, done: 0, total: mediaIds(deck).length };
    fileTitle.focus(); // the button that asked for it goes away
    file = await writeFile();
    fileButtons.turn();
  }

  async function writeFile(): Promise<Exclude<FileState, { ok: null }>> {
    const written = await writeDeckFile(deck, {
      load,
      keep: keepPart,
      onProgress: (done, total) => {
        file = { ok: null, done, total };
      },
    });
    if (!written.ok) return written;
    try {
      return { ok: true, file: makeFile(written.name, written.parts), left: written.left, merged: written.merged };
    } catch {
      return { ok: false, reason: 'failed' }; // the browser has no room for it
    }
  }

  async function handOut(way: FileWay, made: File): Promise<void> {
    if (!fileButtons.settled()) return; // the second tap of a double tap on "siapin file"
    if (way === 'download') {
      downloadFile(made);
      fileOutcome = 'downloaded';
      return;
    }
    const sent = await shareFile(made);
    if (sent === 'failed') {
      fileOutcome = 'send-failed';
      fileFailures += 1;
    } else if (fileOutcome === 'send-failed') fileOutcome = null;
  }

  // As `clear-of-bar`, with room for the notes and the buttons under the title.
  const ROOM_FOR_PANEL = 'scroll-mb-80';
</script>

<div role="group" aria-labelledby="share-title" class="w-full pt-2">
  <h2
    id="share-title"
    bind:this={title}
    tabindex="-1"
    class={[ROOM_FOR_PANEL, 'font-display text-2xl leading-tight font-medium']}
  >
    {t('share.title')}
  </h2>
  <div role="group" aria-labelledby="share-link-title" class="mt-3">
    <h3 id="share-link-title" class="font-mono text-sm text-muted">{t('share.link.title')}</h3>
    <p class="note mt-2">{t('share.link.note')}</p>
    {#if made}
      {#if made.left > 0}
        <p class="note mt-2">{t('share.link.left', { n: made.left })}</p>
      {/if}
      {#if made.merged > 0}
        <p class="note mt-2">{t('share.merged', { n: made.merged })}</p>
      {/if}
      {#if made.long}
        <p class="note mt-2">{t('share.link.long', { n: made.url.length })}</p>
      {/if}
      <div class="mt-3 flex flex-wrap items-center gap-2">
        {#if sendable}
          <button type="button" class="btn-line clear-of-bar" onclick={() => send(made.url)}>{t('share.link.send')}</button>
        {/if}
        <button type="button" class="btn-line clear-of-bar" onclick={() => copy(made.url)}>{t('share.link.copy')}</button>
      </div>
      {#if outcome === 'send-failed'}
        {#key linkFailures}
          <p role="alert" class="note mt-2 text-ink">{t('share.link.sendFailed')}</p>
        {/key}
      {/if}
      {#if byHand}
        <p role="alert" class="note mt-2 text-ink">{t('share.link.manual')}</p>
        <label for="share-link" class="mt-2 block font-mono text-sm text-muted">{t('share.link.field')}</label>
        <input
          id="share-link"
          type="text"
          readonly
          bind:this={field}
          value={made.url}
          class="field clear-of-bar mt-2"
        />
      {/if}
    {:else if link?.ok === false}
      <p role="alert" class="note mt-2 text-ink">{t(LINK_FAILURES[link.reason])}</p>
    {/if}
    <!-- The live region stays in the page so that filling it gets announced. -->
    <p role="status" class="mt-2 font-mono text-sm">
      {link === null ? t('share.link.preparing') : outcome === 'copied' ? t('share.link.copied') : ''}
    </p>
  </div>
  <div role="group" aria-labelledby="share-file-title" class="mt-6">
    <h3
      id="share-file-title"
      bind:this={fileTitle}
      tabindex="-1"
      class={[ROOM_FOR_PANEL, 'font-mono text-sm text-muted']}
    >
      {t('share.file.title')}
    </h3>
    <p class="note mt-2">{t('share.file.note')}</p>
    <!-- As high as the button whose place it takes, so that what comes up below is not under the finger. -->
    <div
      role="status"
      class={[
        'flex flex-col justify-center font-mono text-sm wrap-anywhere',
        (file?.ok === null || ready) && 'mt-3 min-h-12',
      ]}
    >
      {#if file?.ok === null}
        <p>
          {file.total > 0
            ? t('share.file.making', { done: file.done, total: file.total })
            : t('share.file.preparing')}
        </p>
      {:else if ready}
        <p>
          {fileOutcome === 'downloaded'
            ? t('share.file.downloaded')
            : t('share.file.ready', { name: ready.file.name, size: sizeName(ready.file.size) })}
        </p>
        {#if ready.left > 0}
          <p class="mt-2">{t('share.file.left', { n: ready.left })}</p>
        {/if}
        {#if ready.merged > 0}
          <p class="mt-2">{t('share.merged', { n: ready.merged })}</p>
        {/if}
      {/if}
    </div>
    {#if file?.ok === false}
      <p role="alert" class="note mt-2 text-ink">{t(FILE_FAILURES[file.reason])}</p>
    {/if}
    {#if file === null || file.ok === false}
      <button type="button" class="btn-line clear-of-bar mt-3" onclick={prepareFile}>{t('share.file.make')}</button>
    {:else if ready}
      <div class="mt-3 flex flex-wrap items-center gap-2">
        {#each ways as way (way)}
          <button type="button" class="btn-line clear-of-bar" onclick={() => handOut(way, ready.file)}>
            {t(way === 'share' ? 'share.file.send' : 'share.file.download')}
          </button>
        {/each}
      </div>
      {#if fileOutcome === 'send-failed'}
        {#key fileFailures}
          <p role="alert" class="note mt-2 text-ink">{t('share.file.sendFailed')}</p>
        {/key}
      {/if}
    {/if}
  </div>
  <button type="button" aria-label={t('share.close.label')} class="btn-quiet clear-of-bar mt-2" onclick={onclose}>
    {t('share.close')}
  </button>
</div>
