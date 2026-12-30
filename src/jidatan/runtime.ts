// Runs a session: feeds the core with what the devices report, and turns what comes back into sound,
// vibration and snapshots to draw. Everything outside the core arrives through `Devices`.
import { buildPile } from '../core/deck/pile';
import { createRng, shuffle } from '../core/deck/random';
import type { Deck, PileCard } from '../core/deck/types';
import { advance, createPlay, optionsFrom, type PlayInput, type PlayState } from '../core/play/controller';
import type { PlayAction } from '../core/play/keys';
import type { SensorAccess } from '../core/play/view';
import { unguessed } from '../core/session/machine';
import type { Settings } from '../core/settings';
import { createSource, motionSample, orientationSample, type SourceState } from '../core/tilt/source';
import type { RawSample } from '../device/sensors';
import type { SoundName } from '../device/sound';

export const GAP_MS = 1000; // a longer silence between two events means the page was not running

export interface Devices {
  now(): number; // monotonic milliseconds
  seed(): number;
  everyFrame(run: (now: number) => void): () => void;
  onVisibility(run: (visible: boolean) => void): () => void;
  sensors: {
    defaultSign: 1 | -1;
    request(): Promise<SensorAccess>;
    listen(emit: (sample: RawSample) => void): () => void;
  };
  sound: { unlock(): void; play(name: SoundName): void };
  vibrate(name: SoundName): void;
  wakeLock: { hold(): void; release(): void };
  landscape: { enter(): void; leave(): void };
}

export interface Snapshot {
  readonly play: PlayState | null; // null: no session
  readonly access: SensorAccess;
  readonly startedAt: number;
  readonly now: number;
}

export interface Runtime {
  snapshot(): Snapshot;
  start(decks: readonly Deck[], settings: Settings, players: readonly string[]): Promise<boolean>;
  again(which: 'all' | 'unguessed'): Promise<boolean>;
  act(action: PlayAction, source: 'button' | 'key'): void;
  close(): void;
}

const NO_SESSION: Snapshot = { play: null, access: 'granted', startedAt: 0, now: 0 };

export function createRuntime(devices: Devices, onChange: (snapshot: Snapshot) => void): Runtime {
  let snapshot = NO_SESSION;
  let play: PlayState | null = null; // ahead of the snapshot between two notifications
  let source: SourceState = createSource(devices.sensors.defaultSign);
  // What the last `start` was given.
  let dealt: { decks: readonly Deck[]; settings: Settings; players: readonly string[] } | null = null;
  // 'waiting': the devices are taken, the permission is not answered yet.
  let status: 'idle' | 'waiting' | 'running' = 'idle';
  let subscriptions: (() => void)[] = [];
  let attempt = 0; // tells a start that has been overtaken from the latest one
  let lastAt = 0; // time of the last event

  function publish(next: Snapshot): void {
    snapshot = next;
    onChange(next);
  }

  function notify(now: number): void {
    publish({ ...snapshot, play, now });
  }

  function letGo(): void {
    if (status === 'idle') return;
    status = 'idle';
    for (const unsubscribe of subscriptions) unsubscribe();
    subscriptions = [];
    devices.wakeLock.release();
    devices.landscape.leave();
  }

  // Unlocking can stop music that another app is playing, so a muted game leaves it alone.
  function unlockSound(settings: Settings): void {
    if (settings.sound) devices.sound.unlock();
  }

  function signal(name: SoundName): void {
    if (dealt?.settings.sound) devices.sound.play(name);
    if (dealt?.settings.vibrate) devices.vibrate(name);
  }

  function send(input: PlayInput): void {
    if (play === null) return;
    const before = play.session.phase.name;
    const { state, cues } = advance(play, input);
    play = state;
    const after = state.session.phase.name;
    for (const cue of cues) signal(cue);
    if (before !== 'kartu' && after === 'kartu') signal('kartu');
    if (after === 'rekap') letGo();
  }

  // Comes before every event. After a silence the card is put away with the time it had when the page stopped.
  function arrive(now: number): void {
    if (now - lastAt > GAP_MS) send({ type: 'hidden', now: lastAt });
    // A frame carries the time it was due, which can be just before the sample handled ahead of it.
    lastAt = Math.max(lastAt, now);
  }

  function onFrame(now: number): void {
    arrive(now);
    send({ type: 'tick', now });
    notify(now);
  }

  function onSample(sample: RawSample): void {
    const now = devices.now();
    arrive(now);
    const sampled =
      sample.kind === 'orientation'
        ? orientationSample(source, now, sample.beta, sample.gamma)
        : motionSample(source, now, sample.x, sample.y, sample.z);
    source = sampled.state;
    if (sampled.up !== null) send({ type: 'reading', now, up: sampled.up });
    // Samples leave the drawing to the next frame, but a session that has just ended gets no more frames.
    if (status !== 'running') notify(now);
  }

  function onVisibility(visible: boolean): void {
    const now = devices.now();
    if (visible) {
      devices.wakeLock.hold();
      lastAt = now;
      return;
    }
    arrive(now);
    send({ type: 'hidden', now });
    notify(now);
  }

  // Nothing waits before the device calls: browsers only allow them inside the tap itself.
  async function launch(
    pile: readonly PileCard[],
    settings: Settings,
    players: readonly string[],
  ): Promise<boolean> {
    letGo();
    status = 'waiting';
    const mine = ++attempt;
    const asked = devices.sensors.request();
    unlockSound(settings);
    devices.wakeLock.hold();
    if (settings.fullscreen) devices.landscape.enter();

    const access = await asked.catch((): SensorAccess => 'denied');
    if (mine !== attempt) return false;
    const now = devices.now();
    status = 'running';
    source = createSource(devices.sensors.defaultSign);
    play = createPlay(optionsFrom(settings, pile, players, now));
    lastAt = now;
    if (access === 'granted') subscriptions.push(devices.sensors.listen(onSample));
    subscriptions.push(devices.everyFrame(onFrame), devices.onVisibility(onVisibility));
    publish({ play, access, startedAt: now, now });
    return true;
  }

  return {
    snapshot: () => snapshot,

    async start(decks, settings, players) {
      const pile = buildPile(decks, createRng(devices.seed()));
      if (pile.length === 0) return false;
      // A copy, because the same players are used again for as long as sessions follow each other.
      dealt = { decks, settings, players: [...players] };
      return launch(pile, settings, dealt.players);
    },

    async again(which) {
      if (play === null || dealt === null) return false;
      const rng = createRng(devices.seed());
      const pile = which === 'all' ? buildPile(dealt.decks, rng) : shuffle(unguessed(play.session), rng);
      if (pile.length === 0) return false;
      return launch(pile, dealt.settings, dealt.players);
    },

    act(action, source) {
      if (status !== 'running') return;
      const now = devices.now();
      if (dealt !== null) unlockSound(dealt.settings);
      arrive(now);
      send(action === 'benar' || action === 'lewat' ? { type: action, now, source } : { type: action, now });
      notify(now);
    },

    close() {
      attempt++;
      letGo();
      play = null;
      if (snapshot !== NO_SESSION) publish(NO_SESSION);
    },
  };
}
