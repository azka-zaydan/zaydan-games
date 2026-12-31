<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import { OWN_PREFIX, uniqueName } from '../core/deck/edit';
  import type { Deck } from '../core/deck/types';
  import { fileCounts, unpackedDeck, type FileDeck } from '../core/share/deck-file';
  import { findFragment, findLinkData, linkFragment } from '../core/share/link';
  import { receivedDeck, sharedCounts, wikiFilesOf, type SharedDeck } from '../core/share/shared';
  import type { ZipEntry } from '../core/share/zip';
  import { clearFragment, keepFragment, pageAddress, readFragment } from '../device/address';
  import { canDeflate } from '../device/deflate';
  import { movedOn } from '../device/focus';
  import { copyText } from '../device/hand-out';
  import { importPhoto, measurePhoto } from '../device/photo';
  import { pickedFile } from '../device/picked-file';
  import { isIOS, isOnline, isStandalone } from '../device/platform';
  import { randomId } from '../device/random';
  import { t, type MessageKey } from '../i18n';
  import { askForVersion, isReloading } from '../pwa/update';
  import { openDeckFile, storeFilePhotos, type OpenedFile, type PickedFile } from './deck-archive';
  import { after, browserLinks, browserWikiDownloads } from './devices';
  import NamedLine from './NamedLine.svelte';
  import type { Pictures } from './pictures';
  import { settleGate } from './settle';
  import { readLink, type ReadLink } from './share';
  import { fetchSharedPictures } from './shared-pictures';

  interface Props {
    arrived: string | null; // a link that came with the address and is not opened yet
    unanswered: string | null; // a link that was open when a round took this screen away
    taken: () => Promise<readonly string[]>; // the names of the player's own decks
    pictures: Pictures;
    onopened: () => void; // `arrived` is being read here, and a later link may take its place
    onlink: (text: string | null) => void; // what `unanswered` is from now on
    onkept: (link: string) => void; // the deck of this link is stored, perhaps after this screen was left
    onsave: (deck: Deck) => Promise<boolean>;
    onrest: (atRest: boolean) => void; // whether a reload is what the player waits for, so that it loses nothing
    onrelease: (mediaIds: readonly string[]) => void; // pictures were stored for a deck that is not kept
    onclose: (savedId: string | null) => void;
  }

  const {
    arrived,
    unanswered,
    taken,
    pictures,
    onopened,
    onlink,
    onkept,
    onsave,
    onrest,
    onrelease,
    onclose,
  }: Props = $props();

  type Refusal = Extract<ReadLink, { ok: false }>['reason'];
  const REFUSALS: Record<Refusal, MessageKey> = {
    none: 'receive.error.none',
    version: 'receive.error.version',
    'too-long': 'receive.error.tooLong',
    broken: 'receive.error.broken',
  };
  const FILE_REFUSALS: Record<Extract<OpenedFile, { ok: false }>['reason'], MessageKey> = {
    'too-big': 'receive.error.tooBig',
    'not-deck': 'receive.error.notDeck',
    unreadable: 'receive.error.unreadable',
  };

  type Way = 'link' | 'file';
  type Sent =
    | { way: 'link'; deck: SharedDeck; url: string; text: string } // text: what it was read from
    | { way: 'file'; deck: FileDeck; file: PickedFile; entries: readonly ZipEntry[] };

  type Step =
    | { at: 'asking'; problem: { way: Way; reason: MessageKey } | null } // why the latest link or file did not work
    | { at: 'checking'; form: boolean } // the form stays up meanwhile, but a link that arrived has none
    // No card of the deck is ever drawn. `copy` is about the latest tap on "salin link", `problem` about the last save.
    | { at: 'preview'; sent: Sent; copy: 'copied' | 'refused' | null; problem: MessageKey | null }
    | {
        at: 'saving';
        sent: Sent;
        progress: { done: number; total: number } | null; // once there are pictures to store
        stop: AbortController | null; // gives those up; null when there is nothing to give up
      }
    | { at: 'done'; id: string; name: string; missing: number };

  // The browser and the installed app each have a storage of their own.
  const appIsApart = isIOS() && !isStandalone();

  let typed = $state('');
  let step = $state.raw<Step>(
    untrack(() =>
      arrived === null && unanswered === null ? { at: 'asking', problem: null } : { at: 'checking', form: false },
    ),
  );
  let heldBack = $state<string | null>(null); // the link that waits until the player has seen why a file was dropped

  const looksAt = $derived(step.at === 'preview' || step.at === 'saving' ? step.sent : null);
  const progress = $derived(step.at === 'saving' ? step.progress : null);
  const problem = $derived(step.at === 'asking' ? step.problem : null);

  const counts = $derived.by(() => {
    if (looksAt === null) return null;
    if (looksAt.way === 'file') return { ...fileCounts(looksAt.deck), wiki: 0 };
    const { preset, ...others } = sharedCounts(looksAt.deck);
    return { ...others, pictures: preset };
  });

  let title = $state<HTMLElement>();
  let linkInput = $state<HTMLTextAreaElement>();
  let fileInput = $state<HTMLInputElement>();
  let pickButton = $state<HTMLButtonElement>();
  let copyField = $state<HTMLInputElement>();
  let failure = $state<HTMLElement>();
  let okButton = $state<HTMLButtonElement>();

  let turns = 0; // how many links and files were opened, so that a late answer for an earlier one is dropped
  const now = () => performance.now();
  const tapped = settleGate(now); // turns when a tap put other buttons in the place of the tapped one
  const dropped = settleGate(now); // turns when the form came up by itself, because a file was dropped while its pictures were stored
  let gone = false; // this screen was left
  let stopAsking = () => {}; // for a newer version
  let placed: string | null = null; // the fragment this screen put into the address
  onDestroy(() => {
    gone = true;
    if (step.at === 'saving') step.stop?.abort();
    forgetVersion();
  });

  $effect(() =>
    untrack(() => {
      void focusOn(() => title); // the button that led here is gone, and the focus with it
      if (arrived === null && unanswered !== null) void open(unanswered, false);
    }),
  );

  // A link that arrives while a deck is on the screen waits until the player leaves that one: how its saving
  // turned out has to be seen.
  $effect(() => {
    const free = step.at === 'asking' || step.at === 'checking';
    if (arrived === null || !free || arrived === heldBack) return;
    const text = arrived;
    untrack(() => {
      onopened();
      askAgain();
      void focusOn(() => title);
      void open(text, false);
    });
  });

  /** For a control that is only drawn after the change being made. */
  async function focusOn(find: () => HTMLElement | undefined): Promise<void> {
    await tick();
    if (!gone) find()?.focus();
  }

  /** Back to the start, with an empty box. */
  function askAgain(): void {
    step = { at: 'asking', problem: null };
    typed = '';
    heldBack = null;
  }

  function leave(): void {
    if (!dropped.settled()) return;
    heldBack = null; // a link that waited keeps this screen up, and is opened now
    onclose(null);
  }

  /** `form`: whether the link comes from there. */
  async function open(text: string, form: boolean): Promise<void> {
    const turn = ++turns;
    forgetVersion();
    step = { at: 'checking', form };
    onlink(text);
    if (!canDeflate()) {
      refuse('link', 'receive.error.unsupported', form);
      return;
    }
    const read = await readLink(
      text,
      browserLinks((mediaId) => pictures.credit({ kind: 'wiki', mediaId })),
    );
    if (gone || turn !== turns) return;
    const link = findLinkData(text);
    if (!read.ok || !link.ok) {
      refuse('link', REFUSALS[read.ok ? 'broken' : read.reason], form);
      if (!read.ok && read.reason === 'version') waitForVersion(text);
      return;
    }
    lookAt({ way: 'link', deck: read.shared, url: pageAddress() + linkFragment(link.data), text });
    void focusOn(() => title);
  }

  /** The page is loaded again once the version that can read the link is there, and opens it from the address. */
  function waitForVersion(text: string): void {
    const fragment = findFragment(text);
    if (fragment !== null && !readFragment().startsWith(fragment)) {
      keepFragment(fragment); // a pasted one is not there yet
      placed = fragment;
    }
    stopAsking = askForVersion(after, () => {
      step = { at: 'asking', problem: { way: 'link', reason: 'receive.error.version.none' } };
    });
    onrest(true);
  }

  function forgetVersion(): void {
    stopAsking();
    onrest(false);
    // The player went on without that link, so a later reload does not bring it up.
    if (placed !== null && readFragment() === placed && !isReloading()) clearFragment();
    placed = null;
  }

  function refuse(way: Way, reason: MessageKey, form: boolean): void {
    step = { at: 'asking', problem: { way, reason } };
    onlink(null);
    // A link that arrived leaves the focus on the title, above the reason.
    if (form) (way === 'file' ? pickButton : linkInput)?.focus();
  }

  function lookAt(sent: Sent, problem: MessageKey | null = null): void {
    step = { at: 'preview', sent, copy: null, problem };
  }

  /** Back to the preview with what went wrong, brought into view: on a small screen the bar can be over it. */
  async function fail(sent: Sent, reason: MessageKey): Promise<void> {
    lookAt(sent, reason);
    await tick();
    if (!gone) failure?.scrollIntoView({ block: 'nearest' });
  }

  // Has to happen inside the tap itself. Emptied first, or picking the same file again would not be noticed.
  function openPicker(): void {
    if (!fileInput || !tapped.settled()) return;
    onrest(false); // a reload would throw away what is picked
    fileInput.value = '';
    fileInput.click();
  }

  async function take(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
    const picked = event.currentTarget.files?.[0];
    if (!picked) return;
    const turn = ++turns;
    forgetVersion();
    step = { at: 'checking', form: true };
    onlink(null);
    const file = pickedFile(picked);
    const opened = await openDeckFile(file);
    if (gone || turn !== turns) return;
    if (!opened.ok) {
      refuse('file', FILE_REFUSALS[opened.reason], true);
      return;
    }
    lookAt({ way: 'file', deck: opened.packed, file, entries: opened.entries });
    void focusOn(() => title);
  }

  async function copyLink(): Promise<void> {
    if (step.at !== 'preview' || step.sent.way !== 'link') return;
    const { sent } = step;
    const from = document.activeElement; // not always the tapped button: some browsers do not focus it
    const copied = await copyText(sent.url);
    if (gone || step.at !== 'preview' || step.sent !== sent) return;
    step = { ...step, copy: copied ? 'copied' : 'refused' };
    if (copied) return;
    await tick();
    // Someone who went on elsewhere meanwhile stays there.
    if (gone || movedOn(from)) return;
    copyField?.focus();
    copyField?.select();
  }

  async function save(): Promise<void> {
    if (step.at !== 'preview' || !tapped.settled()) return;
    const from = step.sent;
    step = { at: 'saving', sent: from, progress: null, stop: null };
    const got = from.way === 'link' ? await fetchPictures(from) : await storePhotos(from);
    if (got === null) return;

    const { stored, missing } = got;
    const name = uniqueName(from.deck.name, await taken());
    const made = { id: OWN_PREFIX + randomId(), name, now: Date.now(), newId: randomId };
    const deck =
      from.way === 'link' ? receivedDeck(from.deck, made, stored) : unpackedDeck(from.deck, made, stored);
    const kept = await onsave(deck);
    if (!kept) onrelease([...stored.values()]);
    else if (from.way === 'link') onkept(from.text);
    if (gone) return;
    if (kept) {
      tapped.turn();
      step = { at: 'done', id: deck.id, name: deck.name, missing };
      void focusOn(() => okButton);
    } else {
      void focusOn(() => title);
      void fail(from, 'receive.error.save');
    }
  }

  type Got = { stored: Map<string, string>; missing: number }; // media ids by file, and how many files have none

  /** What storing `total` pictures has in common, wherever they come from. */
  function startStoring(sent: Sent, total: number) {
    const own = new AbortController();
    step = { at: 'saving', sent, progress: { done: 0, total }, stop: own };
    void focusOn(() => title);
    return {
      signal: own.signal,
      deps: {
        add: pictures.add,
        newId: randomId,
        now: Date.now,
        onProgress: (done: number, total: number) => {
          // One given up may still end with a picture, when the preview is back or another saving is going on.
          if (!own.signal.aborted && step.at === 'saving') step = { ...step, progress: { done, total } };
        },
        stopped: () => own.signal.aborted,
      },
    };
  }

  /** From here on the deck itself is stored, which is not given up any more. */
  function endStoring(): void {
    if (step.at === 'saving') step = { ...step, stop: null };
    void focusOn(() => title); // the button to give up goes away
  }

  /**
   * Downloads and stores the Commons pictures of a deck from a link. null when the player gave up, or when some are
   * missing because there is no connection, which is said here.
   */
  async function fetchPictures(from: Extract<Sent, { way: 'link' }>): Promise<Got | null> {
    const files = wikiFilesOf(from.deck);
    if (files.length === 0) return { stored: new Map(), missing: 0 };
    if (!isOnline()) {
      await tick(); // takes the line of an earlier try away, so that the new one is announced
      void fail(from, 'receive.error.offline');
      return null;
    }
    const { signal, deps } = startStoring(from, files.length);
    const stored = await fetchSharedPictures(files, { ...deps, wiki: browserWikiDownloads(signal), importPhoto });
    if (signal.aborted) {
      // Also a picture that was on its way into the storage at that moment.
      onrelease([...stored.values()]);
      return null;
    }
    endStoring();
    if (stored.size < files.length && !isOnline()) {
      // Back to the preview, since pictures that are not fetched now would be missing from the deck for good.
      onrelease([...stored.values()]);
      void fail(from, 'receive.error.offline');
      return null;
    }
    return { stored, missing: files.length - stored.size };
  }

  /** Stores the pictures of a deck from a file. null when that failed, which is said here, or the player gave up. */
  async function storePhotos(from: Extract<Sent, { way: 'file' }>): Promise<Got | null> {
    const total = from.entries.length - 1; // all but the deck itself
    if (total === 0) return { stored: new Map(), missing: 0 };
    const { signal, deps } = startStoring(from, total);
    const result = await storeFilePhotos(
      from.file,
      { packed: from.deck, entries: from.entries },
      { ...deps, measure: (bytes) => measurePhoto(bytes, 'image/jpeg') },
    );
    if (signal.aborted) {
      onrelease(result.ok ? [...result.stored.values()] : result.added);
      return null;
    }
    endStoring();
    if (result.ok) return { stored: result.stored, missing: 0 };
    onrelease(result.added);
    if (result.reason === 'save') {
      void fail(from, 'receive.error.save'); // the file is fine, so it can be tried again
      return null;
    }
    askAgain();
    tapped.turn();
    dropped.turn(); // a tap on its way to "batal" lands on the form
    const reason = result.reason === 'unreadable' ? 'receive.error.unreadable' : 'receive.error.photo';
    step = { at: 'asking', problem: { way: 'file', reason } };
    heldBack = arrived;
    return null;
  }

  function giveUp(): void {
    if (step.at !== 'saving') return;
    step.stop?.abort();
    lookAt(step.sent);
    void focusOn(() => title);
  }

  function dismiss(): void {
    if (step.at !== 'preview' || !tapped.settled()) return;
    tapped.turn(); // a link that waited comes up at once
    onlink(null);
    askAgain();
    void focusOn(() => title);
  }

  function finish(): void {
    if (step.at !== 'done' || !tapped.settled()) return;
    const { id } = step;
    tapped.turn();
    // A link that arrived meanwhile keeps this screen up, and is opened now.
    askAgain();
    onclose(id);
  }
</script>

{#snippet heading(text: string)}
  <h1
    bind:this={title}
    tabindex="-1"
    class="mt-4 font-display text-[min(3rem,20vw)] leading-none font-medium tracking-tight text-balance roomy:text-6xl"
  >
    {text}
  </h1>
{/snippet}

{#snippet refusal(way: Way)}
  {#if problem?.way === way}
    <p id="receive-error" role="alert" class="mt-2 text-sm leading-relaxed text-pretty">{t(problem.reason)}</p>
  {/if}
{/snippet}

<main class="page-gutter game-column flex flex-1 flex-col pt-4 roomy:pt-10">
  {#if step.at === 'done'}
    {@render heading(t('receive.preview.title'))}
    <div id="received" role="status" class="mt-6 mb-8 text-lg">
      <p class="leading-relaxed text-pretty wrap-anywhere"><NamedLine line="receive.done" name={step.name} /></p>
      {#if step.missing > 0}
        <p class="mt-2 leading-relaxed text-pretty">{t('receive.done.missing', { n: step.missing })}</p>
      {/if}
    </div>
    <div class="action-bar">
      <div class="action-row">
        <button bind:this={okButton} type="button" aria-describedby="received" class="btn-main" onclick={finish}>
          {t('receive.ok')}
        </button>
      </div>
    </div>
  {:else if looksAt !== null && counts !== null}
    {@render heading(t('receive.preview.title'))}
    <p class="mt-6 font-display text-2xl leading-tight font-medium wrap-anywhere">{looksAt.deck.name}</p>
    <div class="mt-2 font-mono text-sm leading-relaxed text-muted">
      <p>{t(`style.${looksAt.deck.style}`)}</p>
      <p>{t('receive.preview.cards', { n: counts.cards })}</p>
      {#if counts.gifs > 0}
        <p>{t('receive.preview.gifs', { n: counts.gifs })}</p>
      {/if}
      {#if counts.wiki > 0}
        <p>{t('receive.preview.wiki', { n: counts.wiki })}</p>
      {/if}
      {#if counts.pictures > 0}
        <p>{t('receive.preview.pictures', { n: counts.pictures })}</p>
      {/if}
    </div>
    <div class="mt-6 mb-8">
      {#if appIsApart && looksAt.way === 'file'}
        <p class="note">{t('receive.ios.file')}</p>
      {:else if appIsApart && progress === null}
        <p class="note">{t('receive.ios')}</p>
        <button type="button" class="btn-line clear-of-bar mt-3" onclick={copyLink}>{t('receive.copy')}</button>
        {#if looksAt.way === 'link' && step.at === 'preview' && step.copy === 'refused'}
          <p role="alert" class="note mt-2 text-ink">{t('share.link.manual')}</p>
          <label for="received-link" class="mt-2 block font-mono text-sm text-muted">{t('share.link.field')}</label>
          <input
            id="received-link"
            type="text"
            readonly
            bind:this={copyField}
            value={looksAt.url}
            class="field clear-of-bar mt-2"
          />
        {/if}
        <!-- The live region stays in the page so that filling it gets announced. -->
        <p role="status" class="mt-2 font-mono text-sm">
          {step.at === 'preview' && step.copy === 'copied' ? t('receive.copied') : ''}
        </p>
      {/if}
      {#if step.at === 'preview' && step.problem !== null}
        <p bind:this={failure} role="alert" class="note clear-of-bar mt-4 text-ink">{t(step.problem)}</p>
      {/if}
    </div>
    <div class="action-bar">
      <!-- While pictures are stored, the line takes the place of the two buttons, however many rows they need, and the
           button to give up is above that place: a double tap on any of them does no more than one tap. -->
      {#if step.at === 'saving' && step.stop !== null}
        <div class="mb-2 flex justify-end">
          <button type="button" class="btn-quiet" onclick={giveUp}>{t('receive.stop')}</button>
        </div>
      {/if}
      <div class="grid *:[grid-area:1/1]">
        <div class={['action-row', progress !== null && 'invisible']}>
          <button type="button" class="btn-quiet" onclick={dismiss}>{t('receive.cancel')}</button>
          <button type="button" class="btn-main" onclick={save}>{t('receive.save')}</button>
        </div>
        {#if progress !== null}
          <p role="status" class="self-center font-mono text-sm">
            {t(looksAt.way === 'link' ? 'receive.saving.wiki' : 'receive.saving.photos', progress)}
          </p>
        {/if}
      </div>
    </div>
  {:else}
    <button type="button" class="btn-quiet clear-of-bar self-start" onclick={leave}>
      {t('receive.back')}
    </button>
    {@render heading(t('receive.title'))}
    {#if step.at === 'asking' || (step.at === 'checking' && step.form)}
      <form
        class="mt-8"
        onsubmit={(event) => {
          event.preventDefault();
          if (dropped.settled()) void open(typed, true);
        }}
      >
        <label for="link" class="font-mono text-sm text-muted">{t('receive.link.label')}</label>
        <div class="mt-2 flex items-stretch gap-2">
          <!-- Not an input: that joins the lines of a pasted message, and a link with the word after it. -->
          <textarea
            id="link"
            rows="2"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            bind:this={linkInput}
            bind:value={typed}
            oninput={() => onrest(false)}
            onkeydown={(event) => {
              if (event.key !== 'Enter' || event.isComposing) return;
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }}
            aria-invalid={problem?.way === 'link'}
            aria-describedby={problem?.way === 'link' ? 'receive-error' : undefined}
            class="field clear-of-bar resize-none py-2"
          ></textarea>
          <button type="submit" class="btn-line clear-of-bar">{t('receive.link.open')}</button>
        </div>
        {@render refusal('link')}
      </form>
      <button
        bind:this={pickButton}
        type="button"
        aria-describedby={problem?.way === 'file' ? 'receive-error file-note' : 'file-note'}
        class="btn-line clear-of-bar mt-8 self-start"
        onclick={openPicker}
      >
        {t('receive.file.pick')}
      </button>
      {@render refusal('file')}
      <p id="file-note" class="note mt-2">{t('receive.file.note')}</p>
      <input
        bind:this={fileInput}
        type="file"
        accept=".zip,application/zip,application/octet-stream"
        hidden
        onchange={take}
      />
    {/if}
    <p role="status" class="mt-2 mb-8 font-mono text-sm">{step.at === 'checking' ? t('receive.checking') : ''}</p>
  {/if}
</main>
