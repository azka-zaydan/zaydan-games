import type { PileCard } from '../deck/types';
import {
  createSession,
  step,
  type Cue,
  type Sense,
  type SessionConfig,
  type SessionEvent,
  type SessionState,
} from '../session/machine';
import { enoughPlayers } from '../session/players';
import type { Settings, TiltMeans } from '../settings';
import { calibrate, createTilt, feed, isLive, nearBase, nearNeutral, type TiltState } from '../tilt/engine';
import { THRESHOLDS, type Thresholds, type TiltDirection } from '../tilt/trigger';
import type { Vec3 } from '../tilt/vector';

export interface PlayOptions {
  pile: readonly PileCard[];
  config: SessionConfig;
  thresholds: Thresholds | null; // null: tilt never resolves a card (pose detection still works)
  tiltMeans: TiltMeans;
  now: number;
}

export interface PlayState {
  readonly session: SessionState;
  readonly tilt: TiltState;
  readonly thresholds: Thresholds | null;
  readonly tiltMeans: TiltMeans;
}

/**
 * Everything that can happen to a play. Readings alone are not enough to run it: countdowns, flashes and
 * timeouts are noticed on ticks, so the caller must send a `tick` regularly, at least every 250 ms (every
 * animation frame is fine).
 */
export type PlayInput =
  | { type: 'reading'; now: number; up: Vec3 | null }
  | { type: 'tick'; now: number }
  | { type: 'benar'; now: number; source: 'button' | 'key' }
  | { type: 'lewat'; now: number; source: 'button' | 'key' }
  | { type: 'lanjut'; now: number }
  | { type: 'udahan'; now: number }
  | { type: 'hidden'; now: number };

type Played = { state: PlayState; cues: Cue[] };

export function optionsFrom(
  settings: Settings,
  pile: readonly PileCard[],
  players: readonly string[],
  now: number,
): PlayOptions {
  const { secondsPerCard, turnSeconds, jeda, jawaban, named, sensitivity, tiltMeans } = settings;
  return {
    pile,
    config: { secondsPerCard, turnSeconds, jeda, jawaban, players: named && enoughPlayers(players) ? players : [] },
    thresholds: sensitivity === 'mati' ? null : THRESHOLDS[sensitivity],
    tiltMeans,
    now,
  };
}

export function createPlay({ pile, config, thresholds, tiltMeans, now }: PlayOptions): PlayState {
  return { session: createSession(pile, config, now), tilt: createTilt(), thresholds, tiltMeans };
}

export function outcomeFor(direction: TiltDirection, means: TiltMeans): 'benar' | 'lewat' {
  return (direction === 'down') === (means === 'nunduk-benar') ? 'benar' : 'lewat';
}

export function advance(state: PlayState, input: PlayInput): Played {
  const start: Played = { state, cues: [] };
  switch (input.type) {
    case 'reading':
      return read(state, input.now, input.up);
    case 'tick':
      return send(updateSense(start, input.now), input);
    default:
      return send(start, input);
  }
}

function read(state: PlayState, now: number, up: Vec3 | null): Played {
  const start: Played = { state, cues: [] };
  // A silence that ends with this reading is reported first, so the pose after it counts as a new one.
  const heard = isLive(state.tilt, now) ? start : updateSense(start, now);
  const fed = feed(state.tilt, now, up, state.thresholds ?? THRESHOLDS.normal);
  const next = fed.state === state.tilt ? heard.state : { ...heard.state, tilt: fed.state };
  const played = updateSense({ ...heard, state: next }, now);
  // The session ignores outcomes outside `kartu` too; this second fence is deliberate.
  if (fed.fired === null || state.thresholds === null || played.state.session.phase.name !== 'kartu') return played;
  return send(played, { type: outcomeFor(fed.fired, state.tiltMeans), now, source: 'tilt' });
}

// Tells the session what the sensor shows, only when that differs from what it last heard.
function updateSense(played: Played, now: number): Played {
  const { tilt, session } = played.state;
  const last = session.sense;
  const sense: Sense = {
    sensor: isLive(tilt, now),
    upright: tilt.upright,
    nearNeutral: nearNeutral(tilt),
    nearBase: nearBase(tilt),
  };
  // The session itself drops the other readings when there is no sensor, so then only `sensor` counts.
  const isSame =
    sense.sensor === last.sensor &&
    (!sense.sensor ||
      (sense.upright === last.upright &&
        sense.nearNeutral === last.nearNeutral &&
        sense.nearBase === last.nearBase));
  return isSame ? played : send(played, { type: 'sense', now, sense });
}

function send(played: Played, event: SessionEvent): Played {
  const { state, cues } = played;
  const { state: session, effects } = step(state.session, event);
  if (session === state.session && effects.length === 0) return played;
  const calibration = effects.find((effect) => effect.type === 'calibrate');
  const tilt = calibration ? calibrate(state.tilt, event.now, calibration.as) : state.tilt;
  return {
    state: { ...state, session, tilt },
    cues: [...cues, ...effects.flatMap((effect) => (effect.type === 'cue' ? [effect.cue] : []))],
  };
}
