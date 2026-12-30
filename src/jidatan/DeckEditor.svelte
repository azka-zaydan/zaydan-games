<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import {
    DECK_CARDS_MAX,
    addCard,
    changeCard,
    copyCards,
    removeCard,
    renameDeck,
    restyleDeck,
    setCardMedia,
    type CardError,
    type NameError,
  } from '../core/deck/edit';
  import { randomId } from '../core/deck/random';
  import type { Card, CardMedia, Deck, PlayStyle } from '../core/deck/types';
  import { CARD_TEXT_MAX, DECK_NAME_MAX, isBlank, normalizeText } from '../core/deck/validate';
  import { GIF_PROVIDERS } from '../core/media/gif';
  import { isStored, mediaIds } from '../core/media/refs';
  import { t } from '../i18n';
  import { PRESETS } from '../presets';
  import GifPoster from './GifPoster.svelte';
  import MediaCredit from './MediaCredit.svelte';
  import PhotoField from './PhotoField.svelte';
  import type { MediaStore, Pictures } from './pictures';
  import ProviderCredit from './ProviderCredit.svelte';
  import ShareDeck from './ShareDeck.svelte';
  import Thumbnail from './Thumbnail.svelte';

  interface Props {
    opened: Deck; // the deck as it is when the editor opens
    fresh: boolean; // it was just made, and is not kept before it has a card
    failed: boolean; // the latest save did not work
    pictures: Pictures;
    loadMedia: MediaStore['load']; // the stored pictures themselves, for a file with the deck
    onsave: (deck: Deck) => Promise<boolean>;
    ondiscard: (mediaId: string) => void; // a stored picture was picked and did not make it into the deck
    ondelete: () => void;
    onclose: () => void;
  }

  const { opened, fresh, failed, pictures, loadMedia, onsave, ondiscard, ondelete, onclose }: Props = $props();

  /** A card being written or changed. */
  interface Form {
    id: string; // of the card, also before it is in the deck
    text: string;
    media: CardMedia | undefined;
    error: CardError | null;
    busy: boolean; // its picture is being prepared, and it cannot be confirmed before that is done
  }

  const STYLES: readonly PlayStyle[] = ['jelasin', 'peragain'];

  let deck = $state.raw(untrack(() => opened));
  let kept = untrack(() => !fresh);
  let saveSettled = $state(false); // a save of this visit has come to an end

  let name = $state(untrack(() => opened.name));
  let nameError = $state<NameError | null>(null);
  let draft = $state(newDraft());
  let peeking = $state(false);
  let row = $state<Form | null>(null); // the card being changed
  let presetId = $state(PRESETS[0]?.id);
  let deleting = $state(false);
  let sharing = $state(false);

  const newestFirst = $derived([...deck.cards].reverse());
  // Whose GIFs are among the cards.
  const providers = $derived(
    GIF_PROVIDERS.filter((provider) =>
      deck.cards.some(({ media }) => media?.kind === 'gif' && media.provider === provider),
    ),
  );
  const waiting = $derived(draft.busy || (row?.busy ?? false)); // for a picture, so the editor stays open

  let title: HTMLElement;
  let nameInput: HTMLInputElement;
  let draftInput: HTMLInputElement;
  let draftPhoto: PhotoField;
  let shareSpot = $state<HTMLElement>(); // around the share panel
  let tappedShare = false; // the latest tap went to the share panel

  // Stored pictures that were picked and are not in the deck. Not reactive, so that it is up to date in `onDestroy`.
  const loose = new Set<string>();
  let gone = false; // the editor is off the screen

  // The button that led here is gone, and the focus with it.
  onMount(() => title.focus({ preventScroll: true }));

  onDestroy(() => {
    gone = true;
    for (const id of loose) ondiscard(id);
  });

  function newDraft(): Form {
    return { id: randomId(), text: '', media: undefined, error: null, busy: false };
  }

  /** For a control that is only drawn after the change being made. */
  async function focusOn(id: string): Promise<void> {
    await tick();
    document.getElementById(id)?.focus();
  }

  function change(next: Deck): void {
    if (next === deck) return;
    deck = next;
    sharing = false; // the link in the panel holds the deck as it was
    for (const id of mediaIds(next)) loose.delete(id);
    if (!kept && next.cards.length === 0) return;
    kept = true;
    void onsave(next).then(() => {
      saveSettled = true;
    });
  }

  /** Whether the name in the field is the name of the deck now. */
  function saveName(): boolean {
    // Also reached when the field is left after a refusal, whose reason has to stay.
    if (name === deck.name) return true;
    const renamed = renameDeck(deck, name, Date.now());
    nameError = renamed.ok ? null : renamed.reason;
    if (renamed.ok) {
      change(renamed.deck);
      name = deck.name;
    }
    return renamed.ok;
  }

  /** Lets go of a picture that is on no form any more, unless it is in the deck. */
  function drop(media: CardMedia | null | undefined): void {
    if (media && isStored(media) && loose.delete(media.mediaId)) ondiscard(media.mediaId);
  }

  /** Takes in what is picked for `form`, or lets go of it when that form was left before the picture was ready. */
  function pickFor(form: Form): (media: CardMedia | null) => void {
    return (media) => {
      if (media && isStored(media)) loose.add(media.mediaId);
      if (gone || (form !== draft && form !== row)) {
        drop(media);
        return;
      }
      const before = form.media;
      form.media = media ?? undefined;
      drop(before);
    };
  }

  function holdFor(form: Form): (busy: boolean) => void {
    return (busy) => {
      form.busy = busy;
    };
  }

  /** Saves the name, or puts the old one back next to the reason why not. */
  function settleName(): void {
    if (!saveName()) name = deck.name;
  }

  function inShare(target: EventTarget | null): boolean {
    return target instanceof Node && (shareSpot?.contains(target) ?? false);
  }

  function leaveName(event: FocusEvent): void {
    // Not every browser focuses a tapped button. Then the field is left for nothing, and only the tap tells where to.
    const toShare = event.relatedTarget === null ? tappedShare : inShare(event.relatedTarget);
    settleName();
    // A new name closes the panel, and with it goes the button that was about to get the focus.
    if (toShare && !sharing) void focusOn('share');
  }

  /** For a tap in the share panel that left the focus in the name: the link there is of the deck with its old name. */
  function holdStaleTap(event: MouseEvent): void {
    if (!inShare(event.target) || name === deck.name) return;
    settleName();
    if (sharing) return; // the new name was refused
    event.stopPropagation();
    void focusOn('share');
  }

  /** Whether the typed card is in the deck now. */
  function addDraft(): boolean {
    const { id, text, media } = $state.snapshot(draft);
    const added = addCard(deck, { id, text, media }, Date.now());
    draft.error = added.ok ? null : added.reason;
    if (added.ok) {
      change(added.deck);
      draft = newDraft();
      draftPhoto.reset();
    }
    return added.ok;
  }

  function add(): void {
    addDraft();
    draftInput.focus();
  }

  function togglePeek(): void {
    peeking = !peeking;
    showForm(null);
  }

  /** Puts the form of another card, or none, in the place of the one that is open. */
  function showForm(next: Form | null): void {
    const left = row;
    row = next;
    drop(left?.media);
  }

  function editRow(card: Card): void {
    showForm({ id: card.id, text: card.text, media: card.media, error: null, busy: false });
    void focusOn('row-text');
  }

  function closeRow(id: string): void {
    showForm(null);
    void focusOn(`edit-${id}`);
  }

  function saveRow(): void {
    if (row === null) return;
    const { id, text, media } = $state.snapshot(row);
    const now = Date.now();
    const changed = changeCard(deck, id, text, now);
    if (!changed.ok) {
      row.error = changed.reason;
      return;
    }
    change(setCardMedia(changed.deck, id, media ?? null, now));
    closeRow(id);
  }

  function remove(card: Card): void {
    const at = newestFirst.indexOf(card);
    const neighbour = newestFirst[at + 1] ?? newestFirst[at - 1];
    change(removeCard(deck, card.id, Date.now()));
    if (neighbour) {
      // The neighbour being changed has its field in the place of its button.
      void focusOn(neighbour.id === row?.id ? 'row-text' : `edit-${neighbour.id}`);
    } else {
      peeking = false; // so that the next card starts out closed
      draftInput.focus();
    }
  }

  function copy(): void {
    const source = PRESETS.find((preset) => preset.id === presetId);
    if (!source) return;
    change(copyCards(deck, source, randomId, Date.now()));
    void focusOn('peek');
  }

  function closeShare(): void {
    sharing = false;
    void focusOn('share');
  }

  function askDelete(): void {
    deleting = true;
    void focusOn('delete-no');
  }

  function keepDeck(): void {
    deleting = false;
    void focusOn('delete');
  }

  // Keeps the focus where it is, so that a refused name is still in its field when `close` looks at it.
  const keepFocus = (event: MouseEvent) => event.preventDefault();

  function close(): void {
    // What was typed without Enter is not lost: it is saved, or the reason why not keeps the editor open.
    if (!saveName()) {
      nameInput.focus();
      return;
    }
    if (!isBlank(normalizeText(draft.text)) && !addDraft()) {
      draftInput.focus();
      return;
    }
    onclose();
  }

  function cardErrorText(reason: CardError): string {
    return t(`editor.error.${reason}`, { max: reason === 'full' ? DECK_CARDS_MAX : CARD_TEXT_MAX });
  }

  // Keeps a focused control clear of the bar at the bottom.
  const CLEAR_OF_BAR = 'scroll-mb-40';
  // The same, with room for the picture, the buttons and a reason under the field.
  const ROOM_FOR_ROW = 'scroll-mb-80';
  const LABEL = 'font-mono text-sm text-muted';
  const FIELD = 'min-h-12 w-full min-w-0 rounded-md border border-ink bg-card px-3 placeholder:text-muted';
  const BUTTON = `${CLEAR_OF_BAR} min-h-12 shrink-0 cursor-pointer rounded-md border border-ink px-4 font-mono text-sm enabled:hover:bg-ink enabled:hover:text-paper disabled:cursor-default disabled:border-hairline disabled:text-muted`;
  const QUIET = `${CLEAR_OF_BAR} min-h-11 min-w-11 shrink-0 cursor-pointer font-mono text-sm text-cobalt underline decoration-1 underline-offset-4 hover:text-ink disabled:cursor-default disabled:text-muted disabled:no-underline`;
</script>

<svelte:window
  onpointerdowncapture={(event) => (tappedShare = inShare(event.target))}
  onclickcapture={holdStaleTap}
/>

{#snippet errorLine(id: string, text: string)}
  <p {id} role="alert" class="mt-2 text-sm leading-relaxed text-pretty">{text}</p>
{/snippet}

<main class="page-gutter mx-auto flex w-full max-w-[46rem] flex-1 flex-col pt-4 roomy:pt-10">
  <!-- The name is on the screen in its field. -->
  <h1 bind:this={title} tabindex="-1" class="sr-only">{deck.name}</h1>
  <button
    type="button"
    disabled={waiting}
    class="link-quiet min-w-11 cursor-pointer self-start disabled:cursor-default disabled:text-muted disabled:no-underline"
    onmousedown={keepFocus}
    onclick={close}
  >
    {t('editor.back')}
  </button>

  <form
    class="mt-4"
    onsubmit={(event) => {
      event.preventDefault();
      settleName();
    }}
  >
    <label for="name" class={LABEL}>{t('editor.name')}</label>
    <input
      id="name"
      type="text"
      autocomplete="off"
      bind:this={nameInput}
      bind:value={name}
      oninput={() => (nameError = null)}
      onblur={leaveName}
      aria-describedby={nameError === null ? undefined : 'name-error'}
      class={[FIELD, CLEAR_OF_BAR, 'mt-2 py-2 font-display text-2xl font-medium']}
    />
    {#if nameError !== null}
      {@render errorLine('name-error', t(`editor.name.${nameError}`, { max: DECK_NAME_MAX }))}
    {/if}
  </form>

  <fieldset class="mt-8 min-w-0">
    <legend class={LABEL}>{t('editor.style')}</legend>
    <div class="mt-1 grid gap-x-6 gap-y-1 sm:grid-cols-2">
      {#each STYLES as style (style)}
        <div>
          <label
            class="flex min-h-11 cursor-pointer items-center gap-3 decoration-1 underline-offset-4 hover:underline has-checked:text-cobalt"
          >
            <input
              type="radio"
              name="style"
              value={style}
              checked={deck.style === style}
              aria-describedby="style-{style}-help"
              onchange={() => change(restyleDeck(deck, style, Date.now()))}
              class={[CLEAR_OF_BAR, 'size-5 shrink-0 cursor-pointer accent-cobalt']}
            />
            {t(`style.${style}`)}
          </label>
          <p id="style-{style}-help" class="pl-8 text-sm leading-relaxed text-pretty text-muted">
            {t(`editor.style.${style}.help`)}
          </p>
        </div>
      {/each}
    </div>
  </fieldset>

  <!-- The photo field has a form of its own, so it is next to this one and not in it. -->
  <div role="group" aria-labelledby="draft-label" class="mt-8">
    <form
      onsubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <label id="draft-label" for="draft" class={LABEL}>{t('editor.add')}</label>
      <div class="mt-2 flex gap-2">
        <!-- Without autocomplete the browser does not bring up the cards typed before. -->
        <input
          id="draft"
          type="text"
          autocomplete="off"
          placeholder={t('editor.add.placeholder')}
          bind:this={draftInput}
          bind:value={draft.text}
          oninput={() => (draft.error = null)}
          aria-invalid={draft.error !== null}
          aria-describedby={draft.error === null ? undefined : 'draft-error'}
          class={[FIELD, CLEAR_OF_BAR]}
        />
        <button type="submit" disabled={draft.busy} class={BUTTON}>{t('editor.add.button')}</button>
      </div>
      {#if draft.error !== null}
        {@render errorLine('draft-error', cardErrorText(draft.error))}
      {/if}
    </form>
    <PhotoField
      bind:this={draftPhoto}
      media={draft.media}
      text={draft.text}
      {pictures}
      idPrefix="draft"
      onchange={pickFor(draft)}
      onbusy={holdFor(draft)}
    />
  </div>

  <section class="mt-8">
    <div class="flex items-center justify-between gap-4 border-t border-hairline pt-2">
      <p role="status" class="font-mono text-sm">{t('setup.cards', { n: deck.cards.length })}</p>
      <button id="peek" type="button" disabled={deck.cards.length === 0} class={[QUIET, 'text-right']} onclick={togglePeek}>
        {t(peeking ? 'editor.unpeek' : 'editor.peek')}
      </button>
    </div>
    {#if peeking}
      {#if providers.length > 0}
        <div class="my-3 flex flex-wrap items-center gap-x-4 gap-y-3">
          {#each providers as provider (provider)}
            <ProviderCredit {provider} />
          {/each}
        </div>
      {/if}
      <ul role="list" class="mt-2 border-b border-hairline">
        {#each newestFirst as card (card.id)}
          <li class="border-t border-hairline py-2">
            {#if row?.id === card.id}
              <div role="group" aria-labelledby="row-label" class="py-2">
                <form
                  id="row-form"
                  onsubmit={(event) => {
                    event.preventDefault();
                    saveRow();
                  }}
                >
                  <label id="row-label" for="row-text" class={LABEL}>{t('editor.card.text')}</label>
                  <input
                    id="row-text"
                    type="text"
                    autocomplete="off"
                    bind:value={row.text}
                    oninput={() => {
                      if (row) row.error = null;
                    }}
                    onkeydown={(event) => {
                      if (event.key === 'Escape') closeRow(card.id);
                    }}
                    aria-invalid={row.error !== null}
                    aria-describedby={row.error === null ? undefined : 'row-error'}
                    class={[FIELD, ROOM_FOR_ROW, 'mt-2']}
                  />
                  {#if row.error !== null}
                    {@render errorLine('row-error', cardErrorText(row.error))}
                  {/if}
                </form>
                <PhotoField
                  media={row.media}
                  text={row.text}
                  {pictures}
                  idPrefix="row"
                  onchange={pickFor(row)}
                  onbusy={holdFor(row)}
                />
                <div class="mt-2 flex items-center gap-4">
                  <button type="submit" form="row-form" disabled={row.busy} class={BUTTON}>
                    {t('editor.card.save')}
                  </button>
                  <button type="button" class={QUIET} onclick={() => closeRow(card.id)}>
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
                <span class="flex shrink-0 gap-2">
                  <button
                    id="edit-{card.id}"
                    type="button"
                    aria-label={t('editor.card.edit.label', { text: card.text })}
                    class={QUIET}
                    onclick={() => editRow(card)}
                  >
                    {t('editor.card.edit')}
                  </button>
                  <button
                    type="button"
                    aria-label={t('editor.card.remove.label', { text: card.text })}
                    class={[QUIET, 'text-right']}
                    onclick={() => remove(card)}
                  >
                    {t('editor.card.remove')}
                  </button>
                </span>
              </div>
              <MediaCredit media={card.media} {pictures} />
              <GifPoster media={card.media} {pictures} />
            {/if}
          </li>
        {/each}
      </ul>
    {:else if deck.cards.length > 0}
      <p class="text-sm leading-relaxed text-pretty text-muted">{t('editor.hidden')}</p>
    {/if}
  </section>

  {#if deck.cards.length === 0}
    <section class="mt-8">
      <h2 class="font-display text-2xl leading-tight font-medium">{t('editor.copy.title')}</h2>
      <label for="preset" class={[LABEL, 'mt-3 block']}>{t('editor.copy.pick')}</label>
      <div class="mt-2 flex gap-2">
        <select id="preset" bind:value={presetId} class={[FIELD, CLEAR_OF_BAR, 'cursor-pointer']}>
          {#each PRESETS as preset (preset.id)}
            <option value={preset.id}>{preset.name}</option>
          {/each}
        </select>
        <button type="button" class={BUTTON} onclick={copy}>{t('editor.copy.button')}</button>
      </div>
    </section>
  {/if}

  <div class="mt-8 mb-8 flex flex-wrap items-center justify-between gap-x-4 border-t border-hairline pt-2">
    {#if sharing}
      <div bind:this={shareSpot} class="w-full">
        <ShareDeck {deck} {pictures} {loadMedia} onclose={closeShare} />
      </div>
    {:else if deck.cards.length > 0}
      <button id="share" type="button" class={[QUIET, 'text-left']} onclick={() => (sharing = true)}>
        {t('editor.share')}
      </button>
    {/if}
    {#if deleting}
      <!-- The question takes the place of the button that asked it, so a double tap does not answer it. -->
      <div role="group" aria-labelledby="delete-question" class="w-full">
        <p id="delete-question" class="flex min-h-11 items-center text-pretty">{t('editor.delete.confirm')}</p>
        <div class="mt-2 flex items-center gap-4">
          <button type="button" class={BUTTON} onclick={ondelete}>{t('editor.delete.yes')}</button>
          <button id="delete-no" type="button" class={QUIET} onclick={keepDeck}>{t('editor.delete.no')}</button>
        </div>
      </div>
    {:else}
      <button id="delete" type="button" class={QUIET} onclick={askDelete}>{t('editor.delete')}</button>
    {/if}
  </div>

  <div
    class="sticky bottom-0 mt-auto flex items-center justify-between gap-4 border-t border-ink bg-paper pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
  >
    <div class="min-w-0 font-mono text-sm text-pretty">
      <!-- The live region stays in the page so that filling it gets announced. -->
      <p role="status">{saveSettled && !failed ? t('editor.saved') : ''}</p>
      {#if saveSettled && failed}
        <p role="alert">{t('editor.failed')}</p>
      {/if}
    </div>
    <button
      type="button"
      disabled={waiting}
      class="min-h-12 shrink-0 cursor-pointer rounded-md bg-cobalt px-8 font-mono font-bold text-paper hover:bg-ink disabled:cursor-default disabled:bg-hairline disabled:text-muted"
      onmousedown={keepFocus}
      onclick={close}
    >
      {t('editor.done')}
    </button>
  </div>
</main>
