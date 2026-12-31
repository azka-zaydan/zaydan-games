<script lang="ts">
  import { untrack } from 'svelte';
  import { pileStyle } from '../core/deck/pile';
  import type { PlayState } from '../core/play/controller';
  import { keyAction, type PlayAction } from '../core/play/keys';
  import { isFlipped, stageLayout, stageRotation, toggleFlip, type Flip } from '../core/play/stage';
  import {
    answerHint,
    answerLine,
    countdown,
    coverStuck,
    nextPlayer,
    sensorNote,
    timerFraction,
    type SensorAccess,
    type Visual,
  } from '../core/play/view';
  import { currentPlayer, hasNext } from '../core/session/machine';
  import { hasCoarsePointer, hasFinePointer, isIOS, onPortrait } from '../device/platform';
  import { t } from '../i18n';
  import type { ClipOutcome, ClipPlayer } from './clip-player';
  import { onVisibility } from './devices';
  import { fitText } from './fit-text';
  import GiphyMark from './GiphyMark.svelte';
  import PosterName from './PosterName.svelte';
  import { settleGate } from './settle';

  interface Props {
    play: PlayState;
    visual: Visual | null; // what is on the card in play besides its text, once it is known
    video: HTMLVideoElement; // outlives the stage, which only has it on loan
    clipPlayer: ClipPlayer; // plays in `video`
    access: SensorAccess;
    now: number;
    startedAt: number;
    flip: Flip; // outlives the stage, which is gone between two sessions
    onact: (action: PlayAction, source: 'button' | 'key') => void;
  }

  let { play, visual, video, clipPlayer, access, now, startedAt, flip = $bindable(), onact }: Props = $props();

  const coarsePointer = hasCoarsePointer();
  const mouseOnly = hasFinePointer() && !coarsePointer;
  const deniedNote = isIOS() ? 'play.note.denied.ios' : 'play.note.denied';

  let stage: HTMLElement;
  let portrait = $state(false);

  const session = $derived(play.session);
  const phase = $derived(session.phase);
  const rotation = $derived(
    stageRotation({
      portrait,
      rotatable: coarsePointer || play.tilt.lastT !== null,
      side: play.tilt.side,
      flipped: isFlipped(flip, play.tilt.side),
    }),
  );
  const stacked = $derived(stageLayout({ portrait, rotation }) === 'stacked');
  const tone = $derived.by(() => {
    if (phase.name === 'jeda') return 'ink';
    if (phase.name !== 'kilas') return 'paper';
    return ({ benar: 'lime', lewat: 'ink', 'waktu-abis': 'cobalt' } as const)[phase.outcome];
  });

  const sinceStartMs = $derived(now - startedAt);
  const sensorLive = $derived(session.sense.sensor);
  // Nobody expects a laptop to have the sensor, so there the keys are named instead.
  const note = $derived(mouseOnly ? null : sensorNote(access, sensorLive, sinceStartMs));
  const hint = $derived(
    answerHint({
      access,
      sensorLive,
      sinceStartMs,
      tiltOff: play.thresholds === null,
      tiltMeans: play.tiltMeans,
      finePointer: mouseOnly,
    }),
  );
  const isFirstCard = $derived(session.results.length === 0 && session.current === null);
  const rule = $derived(isFirstCard ? pileStyle(session.pile) : null);
  const timeLeft = $derived(timerFraction(session, now));
  // Plain strings, so the text is only measured again when it really changes.
  const cardText = $derived(session.current?.text ?? '');
  const flashWord = $derived(phase.name === 'kilas' ? t(`play.flash.${phase.outcome}`) : '');
  // `kilas` still has the card, and shows nothing of it.
  const onCard = $derived(phase.name === 'kartu' || phase.name === 'jawaban');
  const gif = $derived(onCard && visual?.kind === 'clip' ? visual : null);
  const fromGiphy = $derived(gif?.clip.provider === 'giphy');
  let refused = $state(untrack(() => clipPlayer.refused)); // no video starts here any more
  let unplayable = $state<string | null>(null); // the clip that turned out not to run
  const clip = $derived(gif?.moving && !refused && gif.clip.video !== unplayable ? gif.clip.video : null);
  let running = $state<string | null>(null); // the clip that ran last on this card
  // Until then the text has all the room, as with an image.
  const clipRuns = $derived(clip !== null && running === clip);
  const picture = $derived.by(() => {
    if (visual?.kind === 'image') return visual.url;
    if (gif === null || clip !== null) return null;
    return gif.moving ? gif.clip.image : gif.clip.still;
  });
  let broken = $state<string | null>(null); // the picture that turned out not to be one
  const shownPicture = $derived(picture === broken ? null : picture);
  let loaded = $state<string | null>(null); // the picture whose image has loaded
  // Until then the text has all the room: a picture that never comes must not move it.
  const pictureLoaded = $derived(shownPicture !== null && loaded === shownPicture);
  // Text that made way for a clip stays put while an image takes the place of that clip.
  const beside = $derived(clipRuns || pictureLoaded || (running !== null && shownPicture !== null));
  // The next image has to load by itself, even when it shows the same picture.
  const forgetLoaded = () => () => {
    loaded = null;
  };
  // An image goes on loading after its card has gone, and what comes of it says nothing about the next card's.
  function onImage(event: Event & { currentTarget: Element }): void {
    if (!event.currentTarget.isConnected) return;
    if (event.type === 'load') loaded = shownPicture;
    else broken = shownPicture;
  }
  const player = $derived(currentPlayer(session));
  // Who takes the phone now: the player by name, or anyone else once a turn without names ran out.
  const turnText = $derived.by(() => {
    if (player !== null) return t('play.siap.turn', { name: player });
    return session.handover ? t('play.siap.handover') : null;
  });
  // Nobody holds a laptop to the forehead: whoever guesses turns away from it.
  const facesAway = $derived(mouseOnly && !sensorLive);
  // The line about the turn and the long note about denied sensors leave little room between the others.
  const siapGap = $derived(turnText !== null && note === 'denied' ? 'mt-[2cqh]' : 'mt-[4cqh]');
  const coverLine = $derived.by(() => {
    if (coverStuck(session, now)) return mouseOnly ? 'play.jeda.straighten.click' : 'play.jeda.straighten';
    return mouseOnly ? 'play.jeda.click' : 'play.jeda.tap';
  });
  const hasMore = $derived(hasNext(session));
  const next = $derived(nextPlayer(session));
  const lastOutcome = $derived(session.results.at(-1)?.outcome);

  function borrowVideo(place: HTMLElement): () => void {
    const home = video.parentNode;
    place.append(video);
    return () => home?.append(video);
  }

  $effect(() => {
    if (gif === null) return;
    return () => {
      running = null;
    };
  });

  $effect(() => {
    if (clip === null) return;
    const url = clip;
    let current = true;
    const follow = async (starting: Promise<ClipOutcome>) => {
      const outcome = await starting;
      if (!current || outcome === 'replaced') return;
      if (outcome === 'playing') running = url;
      else unplayable = url;
      refused = clipPlayer.refused;
    };
    const onBroken = () => {
      unplayable = url;
    };
    void follow(clipPlayer.show(url));
    video.addEventListener('error', onBroken); // also once it runs
    const unsubscribe = onVisibility((visible) => {
      if (visible) void follow(clipPlayer.resume());
    });
    return () => {
      current = false;
      video.removeEventListener('error', onBroken);
      unsubscribe();
      clipPlayer.stop();
    };
  });

  $effect(() =>
    onPortrait((value) => {
      portrait = value;
    }),
  );

  $effect(() => {
    const root = document.documentElement;
    root.classList.add('in-play');
    return () => root.classList.remove('in-play');
  });

  // The browser draws its own bar right next to the stage.
  $effect(() => {
    void tone;
    const bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (bar === null) return;
    const before = bar.content;
    bar.content = getComputedStyle(stage).backgroundColor;
    return () => {
      bar.content = before;
    };
  });

  // The video is unlocked first: browsers only allow it inside the tap or key press itself.
  function act(action: PlayAction, source: 'button' | 'key'): void {
    clipPlayer.unlock();
    onact(action, source);
  }

  // On a phone held upright "balik layar" lies where the button that led to the ready screen was.
  const ready = settleGate(() => performance.now());
  $effect(() => {
    if (phase.name === 'siap') ready.turn();
  });

  function turnOver(): void {
    if (!ready.settled()) return;
    clipPlayer.unlock();
    flip = toggleFlip(flip, play.tilt.side);
  }

  function onkeydown(event: KeyboardEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    // The browser presses a focused button by itself.
    const pressesTarget = (event.key === ' ' || event.key === 'Enter') && Boolean(target?.closest('button, a'));
    // It does so again for a key that is held, which would reach the button of the next screen.
    if (event.repeat && pressesTarget) event.preventDefault();
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    if (pressesTarget || target?.closest('input, select, textarea')) return;
    const action = keyAction(phase.name, event.key);
    if (action === null) return;
    event.preventDefault();
    act(action, 'key');
  }

  // A mouse click must not leave the focus on a button, or Space would press it again.
  const keepFocus = (event: MouseEvent) => event.preventDefault();

  const SMALL = 'text-[clamp(0.875rem,min(5.5cqh,4cqw),1.5rem)]';
  const MEDIUM = 'text-[clamp(1rem,min(7cqh,4.5cqw),2rem)]';
  const TITLE = 'font-display text-[min(32cqh,14cqw)] leading-none font-semibold';
  const TITLE_UNDER_TURN = 'font-display text-[min(12cqh,10cqw)] leading-none font-semibold';
  // The title of a laptop is longer, and stays on one line.
  const TITLE_AWAY = 'font-display text-[min(32cqh,9cqw)] leading-none font-semibold';
  const TITLE_AWAY_UNDER_TURN = 'font-display text-[min(12cqh,9cqw)] leading-none font-semibold';
  // Descenders reach below a line this tight; the padding keeps them inside the measured box.
  const FITTED = 'w-full pb-[0.1em] text-center font-display leading-[1.05] font-semibold text-balance';
  // The line under a GIF, which has `--source` for its height: with the same text size, the room for it is as high.
  const SOURCE = 'shrink-0 font-mono leading-[1.5] text-muted';
  // Large text makes the words of the buttons larger. The room around them has to stay with the card.
  const CORNER = 'min-h-[max(44px,min(2.75rem,12cqh))]';
  const PILL = `min-h-[max(44px,min(3.25rem,20cqh))] cursor-pointer rounded-full border px-[max(1.25rem,3cqw)] py-[1.5cqh] font-mono whitespace-nowrap ${MEDIUM}`;
</script>

<svelte:window {onkeydown} />

{#snippet udahan()}
  <button
    type="button"
    class={[
      'relative cursor-pointer rounded-full border px-5 font-mono',
      CORNER,
      tone === 'ink' ? 'border-current' : 'border-muted',
      SMALL,
    ]}
    onmousedown={keepFocus}
    onclick={() => act('udahan', 'button')}
  >
    {t('play.udahan')}
  </button>
{/snippet}

<!-- Lies under the rest of the stage and takes every tap that no other button takes. -->
{#snippet tapAnywhere()}
  <button
    type="button"
    aria-labelledby="tap"
    class="absolute inset-0 cursor-pointer -outline-offset-4"
    onmousedown={keepFocus}
    onclick={() => act('lanjut', 'button')}
  ></button>
{/snippet}

<main
  bind:this={stage}
  class="stage"
  data-phase={phase.name}
  data-rotation={rotation}
  data-tone={tone}
  style:--source={fromGiphy ? '2.25em' : '1.5em'}
  style:--ratio={gif === null ? 1 : gif.clip.width / gif.clip.height}
>
  {#if phase.name === 'siap' || phase.name === 'jeda' || phase.name === 'jawaban'}
    {@render tapAnywhere()}
  {/if}
  {#if timeLeft !== null}
    <div data-timer class="absolute top-0 left-0 h-1.5 bg-cobalt" style:width="{timeLeft * 100}%"></div>
  {/if}

  <div class="pointer-events-none relative grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-y-[8px]">
    <div class={['col-start-1 row-start-1 flex items-center justify-between gap-4 *:[button]:pointer-events-auto', CORNER]}>
      <p class={['font-mono', SMALL]}>
        {#if phase.name === 'siap' && rule !== null}
          {t(`play.rule.${rule}`)}
        {:else if phase.name === 'kartu' && session.current !== null}
          {t(`style.${session.current.style}`)}
        {:else if phase.name === 'jawaban' && lastOutcome !== undefined}
          {t(`play.jawaban.${lastOutcome}`)}
        {/if}
      </p>
      {#if phase.name !== 'kilas' && (phase.name !== 'jawaban' || hasMore)}
        {@render udahan()}
      {/if}
    </div>

    <!-- The video lies over the room for a picture in the card's row, and outside the live region. While it is not shown
      it is still displayed, since it might not be allowed to play otherwise. It is as large as its shape allows. -->
    <div
      {@attach borrowVideo}
      class={[
        'pointer-events-none absolute top-0 left-0 col-start-1 col-end-2 row-start-2 row-end-3',
        'grid place-items-center [container-type:size]',
        '*:aspect-(--ratio) *:w-[min(100cqw,100cqh*var(--ratio))] *:object-contain',
        stacked ? 'h-[calc(50%-1cqh-var(--source))] w-full' : 'h-[calc(100%-var(--source))] w-[calc(50%-1.5cqw)]',
        SMALL,
        !clipRuns && 'opacity-0',
      ]}
    ></div>

    <!-- One live region for the whole session: what is put in it is read out. -->
    <div
      aria-live="polite"
      class={[
        'col-start-1 flex min-h-0 flex-col items-center justify-center text-center',
        // Phases with little in the corners take the whole height.
        phase.name === 'hitung' || phase.name === 'kilas' || phase.name === 'jeda' ? 'row-span-full' : 'row-start-2',
      ]}
    >
      {#if phase.name === 'siap'}
        {#if turnText !== null}
          <!-- As large as the name allows. The note about denied sensors takes several lines on a short stage. -->
          <div class={['flex w-full shrink-0 items-center', note === 'denied' ? 'h-[17cqh]' : 'h-[24cqh]']}>
            <p {@attach fitText(turnText)} class={FITTED}>{turnText}</p>
          </div>
        {/if}
        {#if facesAway}
          <h1 class={turnText === null ? TITLE_AWAY : TITLE_AWAY_UNDER_TURN}>{t('play.siap.title.screen')}</h1>
        {:else}
          <h1 class={turnText === null ? TITLE : TITLE_UNDER_TURN}>{t('play.siap.title')}</h1>
        {/if}
        <!-- A note says how to answer as well, and a short stage has no room for both. -->
        {#if note !== null}
          <p class={[siapGap, 'max-w-[64ch] text-balance text-muted', SMALL]}>
            {t(note === 'denied' ? deniedNote : 'play.note.silent')}
          </p>
        {:else if hint !== null}
          <p class={[siapGap, 'text-balance', MEDIUM]}>{t(`play.hint.${hint}`)}</p>
        {/if}
        <p id="tap" class={[siapGap, 'font-mono text-cobalt', SMALL]}>
          {t(mouseOnly ? 'play.siap.click' : 'play.siap.tap')}
        </p>
      {:else if phase.name === 'hitung'}
        <p class="font-display text-[min(78cqh,60cqw)] leading-[0.85] font-semibold tabular-nums lining-nums">
          {countdown(session, now)}
        </p>
        <p class={['mt-[4cqh] font-mono', SMALL]}>{t('play.hitung.hold')}</p>
      {:else if phase.name === 'kilas'}
        <p {@attach fitText(flashWord)} class={FITTED}>{flashWord}</p>
      {:else if phase.name === 'jeda'}
        <p class={TITLE}>{t('play.jeda.title')}</p>
        <p id="tap" class={['mt-[5cqh] font-mono', SMALL]}>{t(coverLine)}</p>
      {:else}
        <!-- `kartu` and `jawaban` -->
        <!-- The text keeps its element when a picture joins or leaves it, so that it is not read out twice. Its box
          changes size with that, which makes it fit again. -->
        <div
          class={[
            'grid min-h-0 w-full flex-1',
            beside && stacked ? 'grid-rows-2 gap-y-[2cqh]' : 'grid-rows-[minmax(0,1fr)]',
            beside && !stacked ? 'grid-cols-2 gap-x-[3cqw]' : 'grid-cols-[minmax(0,1fr)]',
          ]}
        >
          <!-- The room for a picture, empty on a card without one. -->
          <div class={['picture relative col-start-1 row-start-1 flex min-h-0 min-w-0 flex-col items-center', SMALL]}>
            {#if shownPicture !== null}
              <!-- One that is hidden loads all the same, as long as it is not lazy. -->
              <img
                {@attach forgetLoaded}
                src={shownPicture}
                alt=""
                decoding="async"
                draggable="false"
                class={[
                  'object-contain',
                  gif === null
                    ? 'size-full min-h-0 min-w-0'
                    : 'absolute inset-x-0 top-(--clip-top) mx-auto aspect-(--ratio) w-(--clip-width)',
                  !pictureLoaded && 'hidden',
                ]}
                onload={onImage}
                onerror={onImage}
              />
            {/if}
            {#if gif !== null && beside}
              <!-- Reaches down to the bottom edge of the GIF, which the line hangs on. -->
              <div class="h-[calc(var(--clip-top)+var(--clip-height))] shrink-0"></div>
              <!-- Not read out after every card: the recap names the provider. -->
              {#if fromGiphy}
                <!-- The mark keeps its size; a name that has no room beside it is cut off, so that the line stays one row. -->
                <div
                  aria-hidden="true"
                  class={['flex h-(--source) w-full items-center justify-center gap-[1em] pt-[0.5em]', SOURCE]}
                >
                  <GiphyMark on={tone === 'paper' || tone === 'lime' ? 'light' : 'dark'} class="w-[max(8em,100px)]" />
                  {#if gif.clip.by !== ''}
                    <p class="min-w-0 truncate"><PosterName by={gif.clip.by} /></p>
                  {/if}
                </div>
              {:else}
                <p aria-hidden="true" class={['h-(--source)', SOURCE]}>{t(`gif.provider.${gif.clip.provider}`)}</p>
              {/if}
            {/if}
          </div>
          <div
            class={[
              'flex min-h-0 min-w-0 flex-col items-center justify-center',
              beside && stacked ? 'row-start-2' : 'row-start-1',
              beside && !stacked ? 'col-start-2' : 'col-start-1',
            ]}
          >
            <p data-card {@attach fitText(cardText)} class={FITTED}>{cardText}</p>
          </div>
        </div>
      {/if}
    </div>

    <div class="col-start-1 row-start-3 flex items-center justify-between gap-4 *:[button]:pointer-events-auto">
      {#if phase.name === 'siap' && rotation !== 'none'}
        <button
          type="button"
          class={['relative cursor-pointer rounded-full border border-muted px-5 font-mono', CORNER, SMALL]}
          onmousedown={keepFocus}
          onclick={turnOver}
        >
          {t('play.flip')}
        </button>
      {:else if phase.name === 'kartu'}
        <!-- The outer fifths stay empty, so the buttons are centred at 30% and 70%. -->
        <div class="mx-auto grid w-4/5 grid-cols-2 justify-items-center *:pointer-events-auto">
          <button
            type="button"
            class={[PILL, 'min-w-[28cqw] border-ink']}
            onmousedown={keepFocus}
            onclick={() => act('lewat', 'button')}
          >
            {t('play.lewat')}
          </button>
          <button
            type="button"
            class={[PILL, 'min-w-[28cqw] border-ink bg-lime font-bold']}
            onmousedown={keepFocus}
            onclick={() => act('benar', 'button')}
          >
            {t('play.benar')}
          </button>
        </div>
      {:else if phase.name === 'jawaban'}
        <p id="tap" class={['ml-auto min-w-0 text-right font-mono wrap-anywhere text-cobalt', SMALL]}>
          {t(answerLine(hasMore, mouseOnly, next), { name: next ?? '' })}
        </p>
      {/if}
    </div>
  </div>
</main>

<style>
  .stage {
    --t: env(safe-area-inset-top);
    --r: env(safe-area-inset-right);
    --b: env(safe-area-inset-bottom);
    --l: env(safe-area-inset-left);
    position: fixed;
    inset: 0;
    container-type: size;
    padding: max(0.75rem, 2vmin, var(--t)) max(1rem, 3vmin, var(--r)) max(0.75rem, 2vmin, var(--b))
      max(1rem, 3vmin, var(--l));
    overflow: hidden;
    background: var(--color-paper);
    color: var(--color-ink);
    touch-action: manipulation;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    -webkit-tap-highlight-color: transparent;
  }

  /* The lengths are worked out where they are used, so in what is inside: `cqw` and `cqh` are of this box there. */
  .picture {
    --clip-width: min(100cqw, (100cqh - var(--source)) * var(--ratio));
    --clip-height: calc(var(--clip-width) / var(--ratio));
    --clip-top: calc((100cqh - var(--source) - var(--clip-height)) / 2);
    container-type: size;
  }

  /* A landscape stage on a screen that is upright: the insets turn with it. */
  .stage[data-rotation='right-up'] {
    --t: env(safe-area-inset-right);
    --r: env(safe-area-inset-bottom);
    --b: env(safe-area-inset-left);
    --l: env(safe-area-inset-top);
    inset: auto;
    top: 0;
    left: 0;
    width: 100dvh;
    height: 100dvw;
    transform-origin: 0 0;
    transform: translateX(100dvw) rotate(90deg);
  }

  .stage[data-rotation='left-up'] {
    --t: env(safe-area-inset-left);
    --r: env(safe-area-inset-top);
    --b: env(safe-area-inset-right);
    --l: env(safe-area-inset-bottom);
    inset: auto;
    top: 0;
    left: 0;
    width: 100dvh;
    height: 100dvw;
    transform-origin: 0 0;
    transform: translateY(100dvh) rotate(-90deg);
  }

  .stage[data-tone='lime'] {
    background: var(--color-lime);
  }

  .stage[data-tone='cobalt'] {
    background: var(--color-cobalt);
    color: var(--color-paper);
  }

  .stage[data-tone='ink'] {
    background: var(--color-ink);
    color: var(--color-paper);
  }

  .stage[data-tone='ink'] :focus-visible {
    outline-color: var(--color-paper);
  }
</style>
