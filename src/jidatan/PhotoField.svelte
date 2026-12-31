<script lang="ts">
  import { tick } from 'svelte';
  import { randomId } from '../core/deck/random';
  import type { CardMedia } from '../core/deck/types';
  import type { Clip } from '../core/media/gif';
  import type { Credit } from '../core/media/types';
  import type { Candidate } from '../core/media/wiki';
  import { importPhoto, type PhotoError } from '../device/photo';
  import { isAndroid } from '../device/platform';
  import { t } from '../i18n';
  import { browserWikiDownloads } from './devices';
  import GifPoster from './GifPoster.svelte';
  import GifSearch from './GifSearch.svelte';
  import MediaCredit from './MediaCredit.svelte';
  import type { Pictures } from './pictures';
  import ProviderCredit from './ProviderCredit.svelte';
  import Thumbnail from './Thumbnail.svelte';
  import { downloadPicture } from './wiki';
  import WikiSearch from './WikiSearch.svelte';

  interface Props {
    media: CardMedia | undefined;
    text: string; // of the card, which the search for a photo starts out with
    pictures: Pictures;
    idPrefix: string; // tells the ids of two fields on one screen apart
    onchange: (media: CardMedia | null) => void; // null takes the picture off
    onbusy: (busy: boolean) => void; // a picture is being prepared, or no longer
  }

  type Problem = PhotoError | 'save' | 'download';
  type Search = 'wiki' | 'gif';
  type Kept = { ok: true; media: CardMedia } | { ok: false; reason: Problem };

  const { media, text, pictures, idPrefix, onchange, onbusy }: Props = $props();

  const offersGifs = $derived((pictures.gifs?.providers.length ?? 0) > 0);

  // On an iPhone the picker offers the camera by itself.
  const camera = isAndroid();

  let gone = $state(false); // the built-in picture on the card was replaced since
  let busy = $state(false); // a picture is being prepared
  let error = $state<Problem | null>(null);
  let searching = $state<Search | null>(null); // the search that is open

  let galleryInput: HTMLInputElement;
  let cameraInput = $state<HTMLInputElement>();
  let galleryButton: HTMLButtonElement;
  let searchButton = $state<HTMLButtonElement>();
  let gifButton = $state<HTMLButtonElement>();
  let searchPanel = $state<HTMLElement>();
  let busyLine: HTMLElement;

  /** For when what is on the screen belongs to a card that is done. */
  export function reset(): void {
    error = null;
    searching = null;
  }

  // Has to happen inside the tap itself. Emptied first, or picking the same file again would not be noticed.
  function openPicker(input: HTMLInputElement | undefined): void {
    if (!input) return;
    input.value = '';
    input.click();
  }

  async function take(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
    const file = event.currentTarget.files?.[0];
    if (file) await prepare((into) => keep(file, 'photo', into), 'encode');
  }

  async function choose(candidate: Candidate): Promise<void> {
    await prepare((into) => fetchPicture(candidate, into), 'download');
    await closeSearch();
  }

  /** `unexpected` is what to say when `run` rejects, which it does only for a reason nobody thought of. */
  async function prepare(run: (into: Pictures) => Promise<Kept>, unexpected: Problem): Promise<void> {
    if (busy) return;
    // By the time the picture is ready this field may be gone.
    const report = onchange;
    const reportBusy = onbusy;
    const focused = document.activeElement;
    error = null;
    busy = true;
    reportBusy(true);
    // Caught right here: a rejection must not leave the editor waiting for good.
    const keeping = run(pictures).catch((): Kept => ({ ok: false, reason: unexpected }));
    await tick();
    // A button loses the focus when it is disabled, here or elsewhere on the screen, so the line about the
    // wait holds it in the meantime.
    const held = focused instanceof HTMLButtonElement && focused.disabled;
    if (held) busyLine.focus({ preventScroll: true });
    const kept = await keeping;
    busy = false;
    reportBusy(false);
    if (kept.ok) report(kept.media);
    else error = kept.reason;
    await tick();
    if (held && document.activeElement === busyLine) focused.focus({ preventScroll: true });
  }

  /** Makes a file ready to be shown and stores it. */
  async function keep(file: Blob, kind: 'photo' | 'wiki', into: Pictures, credit?: Credit): Promise<Kept> {
    const photo = await importPhoto(file);
    if (!photo.ok) return photo;
    const { bytes, type, width, height } = photo;
    const id = randomId();
    const record = { id, bytes, type, width, height, createdAt: Date.now() };
    const saved = await into.add(credit ? { ...record, credit } : record);
    return saved ? { ok: true, media: { kind, mediaId: id } } : { ok: false, reason: 'save' };
  }

  async function fetchPicture(candidate: Candidate, into: Pictures): Promise<Kept> {
    // The editor cannot be left while a picture is being prepared, so a download that hangs has to end.
    const file = await downloadPicture(candidate, browserWikiDownloads());
    return file ? keep(file, 'wiki', into, candidate.credit) : { ok: false, reason: 'download' };
  }

  async function chooseGif(clip: Clip): Promise<void> {
    pictures.gifs?.keep(clip);
    error = null;
    onchange({ kind: 'gif', provider: clip.provider, id: clip.id });
    await closeSearch();
  }

  /** In the place of the other search when that one is open. */
  async function openSearch(search: Search): Promise<void> {
    searching = search;
    await tick();
    searchPanel?.querySelector('input')?.focus(); // of the first tab, when there are tabs
  }

  async function closeSearch(): Promise<void> {
    // Someone who went on typing elsewhere during a download stays there. Not every browser focuses a tapped button.
    const at = document.activeElement;
    const leaves = at === document.body || (searchPanel?.contains(at) ?? false);
    const opener = searching === 'gif' ? gifButton : searchButton;
    searching = null;
    await tick();
    if (leaves) opener?.focus();
  }

  function remove(): void {
    error = null;
    onchange(null);
    galleryButton.focus(); // the button that was pressed goes with the picture
  }
</script>

<div class="mt-2">
  <!-- On a phone two in a row, under the picture. The first column is as wide as its longest button, which then stays
       on one line on the narrowest phone. -->
  <div class="grid grid-cols-[auto_1fr] items-center justify-items-start gap-x-4 sm:flex sm:flex-wrap">
    <div class="col-span-2 sm:contents">
      <Thumbnail {media} {pictures} bind:gone />
    </div>
    <button
      id="{idPrefix}-photo-gallery"
      type="button"
      disabled={busy}
      aria-describedby={error === null ? undefined : `${idPrefix}-photo-error`}
      class="btn-quiet clear-of-bar"
      bind:this={galleryButton}
      onclick={() => openPicker(galleryInput)}
    >
      {t('editor.photo.gallery')}
    </button>
    {#if camera}
      <button
        id="{idPrefix}-photo-camera"
        type="button"
        disabled={busy}
        aria-describedby={error === null ? undefined : `${idPrefix}-photo-error`}
        class="btn-quiet clear-of-bar"
        onclick={() => openPicker(cameraInput)}
      >
        {t('editor.photo.camera')}
      </button>
    {/if}
    <button
      id="{idPrefix}-photo-search"
      type="button"
      disabled={busy}
      aria-describedby={error === null ? undefined : `${idPrefix}-photo-error`}
      class="btn-quiet clear-of-bar"
      bind:this={searchButton}
      onclick={() => openSearch('wiki')}
    >
      {t('editor.photo.search')}
    </button>
    {#if offersGifs}
      <button
        id="{idPrefix}-gif-search"
        type="button"
        disabled={busy}
        aria-describedby={error === null ? undefined : `${idPrefix}-photo-error`}
        class="btn-quiet clear-of-bar"
        bind:this={gifButton}
        onclick={() => openSearch('gif')}
      >
        {t('editor.gif.search')}
      </button>
    {/if}
    {#if media}
      <button type="button" disabled={busy} class="btn-quiet clear-of-bar" onclick={remove}>
        {t(media.kind === 'gif' ? 'editor.gif.remove' : 'editor.photo.remove')}
      </button>
    {/if}
  </div>
  {#if gone}
    <p role="alert" class="mt-2 text-sm leading-relaxed text-pretty">{t('editor.photo.gone')}</p>
  {/if}
  <MediaCredit {media} {pictures} />
  {#if media?.kind === 'gif'}
    <div class="my-3 flex flex-wrap items-center gap-x-4 gap-y-1">
      <ProviderCredit provider={media.provider} />
      <GifPoster {media} {pictures} />
    </div>
  {/if}
  <input bind:this={galleryInput} type="file" accept="image/*" hidden onchange={take} />
  {#if camera}
    <input bind:this={cameraInput} type="file" accept="image/*" capture="environment" hidden onchange={take} />
  {/if}
  {#if searching === 'wiki'}
    <div bind:this={searchPanel}>
      <WikiSearch {idPrefix} {text} {busy} onpick={choose} onclose={closeSearch} />
    </div>
  {:else if searching === 'gif' && pictures.gifs}
    <!-- Closed off while a photo is being prepared, which would take the place of a GIF picked meanwhile. -->
    <fieldset role="presentation" disabled={busy} class="min-w-0" bind:this={searchPanel}>
      <GifSearch
        {idPrefix}
        gifs={pictures.gifs}
        providers={pictures.gifs.providers}
        onpick={chooseGif}
        onclose={closeSearch}
      />
    </fieldset>
  {/if}
  <!-- The live region stays in the page so that filling it gets announced. -->
  <p bind:this={busyLine} role="status" tabindex="-1" class="font-mono text-sm">
    {busy ? t('editor.photo.busy') : ''}
  </p>
  {#if error !== null}
    <p id="{idPrefix}-photo-error" role="alert" class="mt-2 text-sm leading-relaxed text-pretty">
      {t(error === 'download' ? 'wiki.failed' : `editor.photo.error.${error}`)}
    </p>
  {/if}
</div>
