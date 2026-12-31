<script module lang="ts">
  import type { CardError } from '../core/deck/edit';
  import type { Card, CardMedia } from '../core/deck/types';

  /** A card being written or changed. */
  export interface Form {
    id: string; // of the card, also before it is in the deck
    text: string;
    media: CardMedia | undefined;
    error: CardError | null;
    busy: boolean; // its picture is being prepared, and it cannot be confirmed before that is done
  }
</script>

<script lang="ts">
  import { t } from '../i18n';
  import GifPoster from './GifPoster.svelte';
  import MediaCredit from './MediaCredit.svelte';
  import PhotoField from './PhotoField.svelte';
  import type { Pictures } from './pictures';
  import Thumbnail from './Thumbnail.svelte';

  interface Props {
    card: Card;
    form: Form | null; // of the card being changed, which can be another one
    asking: boolean; // whether to remove this card
    pictures: Pictures;
    errorText: (reason: CardError) => string;
    pickFor: (form: Form) => (media: CardMedia | null) => void;
    holdFor: (form: Form) => (busy: boolean) => void;
    onedit: () => void;
    onsave: () => void;
    oncancel: () => void;
    onask: () => void;
    onkeep: () => void;
    onremove: () => void;
  }

  let {
    card,
    form = $bindable(),
    asking,
    pictures,
    errorText,
    pickFor,
    holdFor,
    onedit,
    onsave,
    oncancel,
    onask,
    onkeep,
    onremove,
  }: Props = $props();

  // As `clear-of-bar`, with room for the picture, the buttons and a reason under the field.
  const ROOM_FOR_ROW = 'scroll-mb-80';
</script>

<li class="border-t border-hairline py-2">
  {#if form?.id === card.id}
    <div role="group" aria-labelledby="row-label" class="py-2">
      <form
        id="row-form"
        onsubmit={(event) => {
          event.preventDefault();
          onsave();
        }}
      >
        <label id="row-label" for="row-text" class="font-mono text-sm text-muted">{t('editor.card.text')}</label>
        <input
          id="row-text"
          type="text"
          autocomplete="off"
          bind:value={form.text}
          oninput={() => {
            if (form) form.error = null;
          }}
          onkeydown={(event) => {
            if (event.key === 'Escape') oncancel();
          }}
          aria-invalid={form.error !== null}
          aria-describedby={form.error === null ? undefined : 'row-error'}
          class={['field mt-2', ROOM_FOR_ROW]}
        />
        {#if form.error !== null}
          <p id="row-error" role="alert" class="mt-2 text-sm leading-relaxed text-pretty">{errorText(form.error)}</p>
        {/if}
      </form>
      <PhotoField
        media={form.media}
        text={form.text}
        {pictures}
        idPrefix="row"
        onchange={pickFor(form)}
        onbusy={holdFor(form)}
      />
      <div class="mt-2 flex items-center gap-4">
        <button type="submit" form="row-form" disabled={form.busy} class="btn-line clear-of-bar">
          {t('editor.card.save')}
        </button>
        <button type="button" class="btn-quiet clear-of-bar" onclick={oncancel}>
          {t('editor.card.cancel')}
        </button>
      </div>
    </div>
  {:else}
    <div class="flex items-center justify-between gap-4">
      <span class="flex min-w-0 items-center gap-3">
        <!-- No space in between: without a picture it would be left in front of the text. -->
        <Thumbnail media={card.media} {pictures} /><span
          class="min-w-0 font-display text-xl leading-snug font-medium wrap-anywhere">{card.text}</span
        >
      </span>
      {#if !asking}
        <span class="flex shrink-0 gap-4">
          <button
            id="edit-{card.id}"
            type="button"
            aria-label={t('editor.card.edit.label', { text: card.text })}
            class="btn-quiet clear-of-bar"
            onclick={onedit}
          >
            {t('editor.card.edit')}
          </button>
          <button
            id="remove-{card.id}"
            type="button"
            aria-label={t('editor.card.remove.label', { text: card.text })}
            class="btn-quiet clear-of-bar justify-end"
            onclick={onask}
          >
            {t('editor.card.remove')}
          </button>
        </span>
      {/if}
    </div>
    <MediaCredit media={card.media} {pictures} />
    <GifPoster media={card.media} {pictures} />
    {#if asking}
      <div role="group" aria-labelledby="remove-question">
        <p id="remove-question" class="flex min-h-11 items-center text-pretty">{t('editor.card.delete.ask')}</p>
        <div class="my-2 flex items-center gap-4">
          <button type="button" class="btn-line clear-of-bar" onclick={onremove}>{t('editor.delete.yes')}</button>
          <button id="remove-no" type="button" class="btn-quiet clear-of-bar" onclick={onkeep}>
            {t('editor.delete.no')}
          </button>
        </div>
      </div>
    {/if}
  {/if}
</li>
