<script lang="ts">
  import { tick } from 'svelte';
  import { randomId } from '../core/deck/random';
  import type { CardMedia } from '../core/deck/types';
  import { importPhoto, type PhotoError } from '../device/photo';
  import { isAndroid } from '../device/platform';
  import { t } from '../i18n';
  import type { Pictures } from './pictures';
  import Thumbnail from './Thumbnail.svelte';

  interface Props {
    media: CardMedia | undefined;
    pictures: Pictures;
    idPrefix: string; // tells the ids of two fields on one screen apart
    onchange: (media: CardMedia | null) => void; // null takes the picture off
    onbusy: (busy: boolean) => void; // a picture is being prepared, or no longer
  }

  const { media, pictures, idPrefix, onchange, onbusy }: Props = $props();

  // On an iPhone the picker offers the camera by itself.
  const camera = isAndroid();

  let busy = $state(false); // a picture is being prepared
  let error = $state<PhotoError | 'save' | null>(null);

  let galleryInput: HTMLInputElement;
  let cameraInput = $state<HTMLInputElement>();
  let galleryButton: HTMLButtonElement;
  let busyLine: HTMLElement;

  /** For when the reason belongs to a card that is done. */
  export function clearError(): void {
    error = null;
  }

  // Has to happen inside the tap itself. Emptied first, or picking the same file again would not be noticed.
  function openPicker(input: HTMLInputElement | undefined): void {
    if (!input) return;
    input.value = '';
    input.click();
  }

  async function take(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
    const file = event.currentTarget.files?.[0];
    if (!file || busy) return;
    // By the time the picture is ready this field may be gone.
    const report = onchange;
    const reportBusy = onbusy;
    const focused = document.activeElement;
    error = null;
    busy = true;
    reportBusy(true);
    const keeping = keep(file, pictures);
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
  async function keep(
    file: File,
    into: Pictures,
  ): Promise<{ ok: true; media: CardMedia } | { ok: false; reason: PhotoError | 'save' }> {
    const photo = await importPhoto(file);
    if (!photo.ok) return photo;
    const { bytes, type, width, height } = photo;
    const id = randomId();
    const saved = await into.add({ id, bytes, type, width, height, createdAt: Date.now() });
    return saved ? { ok: true, media: { kind: 'photo', mediaId: id } } : { ok: false, reason: 'save' };
  }

  function remove(): void {
    error = null;
    onchange(null);
    galleryButton.focus(); // the button that was pressed goes with the picture
  }

  const QUIET =
    'scroll-mb-40 min-h-11 min-w-11 shrink-0 cursor-pointer font-mono text-sm text-cobalt underline decoration-1 underline-offset-4 hover:text-ink disabled:cursor-default disabled:text-muted disabled:no-underline';
</script>

<div class="mt-2">
  <div class="flex flex-wrap items-center gap-x-4">
    <Thumbnail {media} {pictures} />
    <button
      id="{idPrefix}-photo-gallery"
      type="button"
      disabled={busy}
      aria-describedby={error === null ? undefined : `${idPrefix}-photo-error`}
      class={QUIET}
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
        class={QUIET}
        onclick={() => openPicker(cameraInput)}
      >
        {t('editor.photo.camera')}
      </button>
    {/if}
    {#if media}
      <button type="button" disabled={busy} class={QUIET} onclick={remove}>{t('editor.photo.remove')}</button>
    {/if}
  </div>
  <input bind:this={galleryInput} type="file" accept="image/*" hidden onchange={take} />
  {#if camera}
    <input bind:this={cameraInput} type="file" accept="image/*" capture="environment" hidden onchange={take} />
  {/if}
  <!-- The live region stays in the page so that filling it gets announced. -->
  <p bind:this={busyLine} role="status" tabindex="-1" class="font-mono text-sm">
    {busy ? t('editor.photo.busy') : ''}
  </p>
  {#if error !== null}
    <p id="{idPrefix}-photo-error" role="alert" class="mt-2 text-sm leading-relaxed text-pretty">
      {t(`editor.photo.error.${error}`)}
    </p>
  {/if}
</div>
