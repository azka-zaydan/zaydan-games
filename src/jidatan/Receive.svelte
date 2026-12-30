<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import { OWN_PREFIX, uniqueName } from '../core/deck/edit';
  import { randomId } from '../core/deck/random';
  import type { Deck } from '../core/deck/types';
  import { findLinkData, linkFragment } from '../core/share/link';
  import { receivedDeck, sharedCounts, wikiFilesOf, type SharedDeck } from '../core/share/shared';
  import { pageAddress } from '../device/address';
  import { canDeflate } from '../device/deflate';
  import { copyText } from '../device/hand-out';
  import { importPhoto } from '../device/photo';
  import { isIOS } from '../device/platform';
  import { t, type MessageKey } from '../i18n';
  import { isStandalone } from '../pwa/prompt';
  import { browserLinks, browserWikiDownloads } from './devices';
  import type { Pictures } from './pictures';
  import { SETTLE_MS } from './settle';
  import { readLink, type ReadLink } from './share';
  import { fetchSharedPictures } from './shared-pictures';

  interface Props {
    arrived: string | null; // a link that came with the address and is not opened yet
    taken: readonly string[]; // the names of the player's own decks
    pictures: Pictures;
    onopened: () => void; // `arrived` is being read here, and a later link may take its place
    onsave: (deck: Deck) => Promise<boolean>;
    onrelease: (mediaIds: readonly string[]) => void; // pictures were stored for a deck that is not kept
    onclose: (savedId: string | null) => void;
  }

  const { arrived, taken, pictures, onopened, onsave, onrelease, onclose }: Props = $props();

  type Refusal = Extract<ReadLink, { ok: false }>['reason'];
  const REFUSALS: Record<Refusal, MessageKey> = {
    none: 'receive.error.none',
    version: 'receive.error.version',
    'too-long': 'receive.error.tooLong',
    broken: 'receive.error.broken',
  };

  // Safari and the installed app each have a storage of their own.
  const apart = isIOS() && !isStandalone();

  let typed = $state('');
  let asking = $state(untrack(() => arrived === null)); // the form is up; a link that arrived needs none
  let checking = $state(false);
  let problem = $state<MessageKey | null>(null); // why the latest link or save did not work
  // The deck to look at, and its link. No card of it is ever drawn here.
  let preview = $state.raw<{ shared: SharedDeck; url: string } | null>(null);
  let copy = $state<'copied' | 'refused' | null>(null); // of the latest tap on "salin link"
  let saving = $state(false);
  let progress = $state.raw<{ done: number; total: number } | null>(null); // while there are pictures to download
  let download = $state.raw<AbortController | null>(null); // the one going on, to give it up with
  let saved = $state.raw<{ id: string; name: string; missing: number } | null>(null);

  const counts = $derived(preview && sharedCounts(preview.shared));

  let title = $state<HTMLElement>();
  let linkInput = $state<HTMLTextAreaElement>();
  let copyField = $state<HTMLInputElement>();
  let okButton = $state<HTMLButtonElement>();

  let turns = 0; // how many links were opened, so that a late answer for an earlier one is dropped
  let turnedAt = -Infinity; // when a tap put other buttons in the place of the tapped one
  let gone = false; // this screen was left
  onDestroy(() => {
    gone = true;
    download?.abort();
  });

  // The button that led here is gone, and the focus with it.
  $effect(() => untrack(() => void focusOn(() => title)));

  // A link that arrives while a deck is on the screen waits until the player leaves that one: how its saving
  // turned out has to be seen.
  $effect(() => {
    if (arrived === null || preview !== null) return;
    const text = arrived;
    untrack(() => {
      onopened();
      askAgain();
      asking = false;
      void focusOn(() => title);
      void open(text);
    });
  });

  /** For a control that is only drawn after the change being made. */
  async function focusOn(find: () => HTMLElement | undefined): Promise<void> {
    await tick();
    if (!gone) find()?.focus();
  }

  /** Whether a tap is meant for the button it lands on, and is not the second one of a double tap. */
  const isSettled = () => performance.now() - turnedAt >= SETTLE_MS;

  /** Back to the start, with an empty box. */
  function askAgain(): void {
    preview = null;
    problem = null;
    copy = null;
    typed = '';
    asking = true;
  }

  async function open(text: string): Promise<void> {
    const turn = ++turns;
    problem = null;
    if (!canDeflate()) {
      refuse('receive.error.unsupported');
      return;
    }
    checking = true;
    const read = await readLink(
      text,
      browserLinks((mediaId) => pictures.credit({ kind: 'wiki', mediaId })),
    );
    if (gone || turn !== turns) return;
    checking = false;
    const link = findLinkData(text);
    if (!read.ok || !link.ok) {
      refuse(REFUSALS[read.ok ? 'broken' : read.reason]);
      return;
    }
    asking = false;
    preview = { shared: read.shared, url: pageAddress() + linkFragment(link.data) };
    void focusOn(() => title);
  }

  function refuse(reason: MessageKey): void {
    checking = false;
    problem = reason;
    // A link that arrived leaves the focus on the title, above the reason.
    if (asking) linkInput?.focus();
    asking = true;
  }

  async function copyLink(): Promise<void> {
    const from = preview;
    if (from === null) return;
    const copied = await copyText(from.url);
    if (gone || preview !== from) return;
    copy = copied ? 'copied' : 'refused';
    if (copied) return;
    await focusOn(() => copyField);
    copyField?.select();
  }

  async function save(): Promise<void> {
    if (preview === null || saving || !isSettled()) return;
    const { shared } = preview;
    const files = wikiFilesOf(shared);
    saving = true;
    problem = null;
    copy = null;
    const stored = files.length > 0 ? await fetchPictures(files) : new Map<string, string>();
    if (stored === null) return;

    const made = { id: OWN_PREFIX + randomId(), name: uniqueName(shared.name, taken), now: Date.now(), newId: randomId };
    const deck = receivedDeck(shared, made, stored);
    const kept = await onsave(deck);
    if (!kept) onrelease([...stored.values()]);
    if (gone) return;
    saving = false;
    progress = null;
    if (kept) {
      turnedAt = performance.now();
      saved = { id: deck.id, name: deck.name, missing: files.length - stored.size };
      void focusOn(() => okButton);
    } else {
      problem = 'receive.error.save';
      void focusOn(() => title);
    }
  }

  /** Stores the pictures of these Commons files: their media ids by file, or null when the player gave up. */
  async function fetchPictures(files: readonly string[]): Promise<Map<string, string> | null> {
    const own = new AbortController();
    download = own;
    progress = { done: 0, total: files.length };
    void focusOn(() => title);
    const stored = await fetchSharedPictures(files, {
      wiki: browserWikiDownloads(own.signal),
      importPhoto,
      add: pictures.add,
      newId: randomId,
      now: Date.now,
      onProgress: (done, total) => {
        progress = { done, total };
      },
      stopped: () => own.signal.aborted,
    });
    if (own.signal.aborted) {
      // Also a picture that was on its way into the storage at that moment.
      onrelease([...stored.values()]);
      return null;
    }
    download = null; // from here on the deck itself is stored, which is not given up any more
    void focusOn(() => title); // the button to give up goes away
    return stored;
  }

  function giveUp(): void {
    download?.abort();
    download = null;
    progress = null;
    saving = false;
    void focusOn(() => title);
  }

  function dismiss(): void {
    if (saving || !isSettled()) return;
    turnedAt = performance.now(); // a link that waited comes up at once
    askAgain();
    void focusOn(() => title);
  }

  function finish(): void {
    if (saved === null || !isSettled()) return;
    const { id } = saved;
    turnedAt = performance.now();
    // A link that arrived meanwhile keeps this screen up, and is opened now.
    saved = null;
    askAgain();
    onclose(id);
  }

  const LINE = 'mt-2 leading-relaxed text-pretty';
  const NOTE = 'mt-2 text-sm leading-relaxed text-pretty';
  // Keeps a focused control clear of a notice at the bottom.
  const CLEAR_OF_BAR = 'scroll-mb-40';
  const BUTTON = `${CLEAR_OF_BAR} min-h-12 shrink-0 cursor-pointer rounded-md border border-ink px-4 font-mono text-sm hover:bg-ink hover:text-paper`;
  const QUIET = `${CLEAR_OF_BAR} min-h-11 min-w-11 shrink-0 cursor-pointer text-left font-mono text-sm text-cobalt underline decoration-1 underline-offset-4 hover:text-ink`;
  const FIELD = `${CLEAR_OF_BAR} min-h-12 w-full min-w-0 rounded-md border border-ink bg-card px-3`;
</script>

{#snippet heading(text: string)}
  <h1
    bind:this={title}
    tabindex="-1"
    class="mt-4 font-display text-5xl leading-none font-medium tracking-tight text-balance roomy:text-6xl"
  >
    {text}
  </h1>
{/snippet}

<main class="page-gutter mx-auto flex w-full max-w-[46rem] flex-1 flex-col pt-4 pb-8 roomy:pt-10">
  {#if saved !== null}
    {@render heading(t('receive.preview.title'))}
    <div id="received" role="status" class="mt-6 text-lg">
      <p class="leading-relaxed text-pretty wrap-anywhere">{t('receive.done', { name: saved.name })}</p>
      {#if saved.missing > 0}
        <p class={LINE}>{t('receive.done.missing', { n: saved.missing })}</p>
      {/if}
    </div>
    <button
      bind:this={okButton}
      type="button"
      aria-describedby="received"
      class={[BUTTON, 'mt-6 self-start']}
      onclick={finish}
    >
      {t('receive.ok')}
    </button>
  {:else if preview !== null && counts !== null}
    {@render heading(t('receive.preview.title'))}
    <p class="mt-6 font-display text-2xl leading-tight font-medium wrap-anywhere">{preview.shared.name}</p>
    <div class="mt-2 font-mono text-sm leading-relaxed text-muted">
      <p>{t(`style.${preview.shared.style}`)}</p>
      <p>{t('receive.preview.cards', { n: counts.cards })}</p>
      {#if counts.gifs > 0}
        <p>{t('receive.preview.gifs', { n: counts.gifs })}</p>
      {/if}
      {#if counts.wiki > 0}
        <p>{t('receive.preview.wiki', { n: counts.wiki })}</p>
      {/if}
      {#if counts.preset > 0}
        <p>{t('receive.preview.pictures', { n: counts.preset })}</p>
      {/if}
    </div>
    {#if progress !== null}
      <!-- The line takes the place of the button that started this, so a double tap does not call it off. -->
      <p role="status" class="mt-6 flex min-h-12 items-center font-mono text-sm">
        {t('receive.saving.wiki', progress)}
      </p>
      {#if download !== null}
        <button type="button" class={[QUIET, 'mt-2 self-start']} onclick={giveUp}>{t('receive.stop')}</button>
      {/if}
    {:else}
      {#if apart}
        <p class={[NOTE, 'mt-6']}>{t('receive.ios')}</p>
        <button type="button" class={[BUTTON, 'mt-3 self-start']} onclick={copyLink}>{t('receive.copy')}</button>
        {#if copy === 'refused'}
          <p role="alert" class={NOTE}>{t('share.link.manual')}</p>
          <label for="received-link" class="mt-2 block font-mono text-sm text-muted">{t('share.link.field')}</label>
          <input
            id="received-link"
            type="text"
            readonly
            bind:this={copyField}
            value={preview.url}
            class={[FIELD, 'mt-2']}
          />
        {/if}
        <!-- The live region stays in the page so that filling it gets announced. -->
        <p role="status" class="mt-2 font-mono text-sm">{copy === 'copied' ? t('receive.copied') : ''}</p>
      {/if}
      {#if problem !== null}
        <p role="alert" class={[NOTE, 'mt-4']}>{t(problem)}</p>
      {/if}
      <div class="mt-6 flex flex-wrap items-center gap-4">
        <button type="button" class={BUTTON} onclick={save}>{t('receive.save')}</button>
        <button type="button" class={QUIET} onclick={dismiss}>{t('receive.cancel')}</button>
      </div>
    {/if}
  {:else}
    <button type="button" class="link-quiet min-w-11 scroll-mb-40 cursor-pointer self-start" onclick={() => onclose(null)}>
      {t('receive.back')}
    </button>
    {@render heading(t('receive.title'))}
    {#if problem !== null}
      <p id="link-error" role="alert" class="mt-6 leading-relaxed text-pretty">{t(problem)}</p>
    {/if}
    {#if asking}
      <form
        class="mt-8"
        onsubmit={(event) => {
          event.preventDefault();
          void open(typed);
        }}
      >
        <label for="link" class="font-mono text-sm text-muted">{t('receive.link.label')}</label>
        <div class="mt-2 flex items-start gap-2">
          <!-- Not an input: that joins the lines of a pasted message, and a link with the word after it. -->
          <textarea
            id="link"
            rows="2"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            bind:this={linkInput}
            bind:value={typed}
            onkeydown={(event) => {
              if (event.key !== 'Enter' || event.isComposing) return;
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }}
            aria-describedby={problem === null ? undefined : 'link-error'}
            class={[FIELD, 'resize-none py-2']}
          ></textarea>
          <button type="submit" class={BUTTON}>{t('receive.link.open')}</button>
        </div>
      </form>
    {/if}
    <p role="status" class="mt-2 font-mono text-sm">{checking ? t('receive.checking') : ''}</p>
  {/if}
</main>
