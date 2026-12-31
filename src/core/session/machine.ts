import type { PileCard } from '../deck/types';
import type { SecondsPerCard, TurnSeconds } from '../settings';
import { drawFor, nextTurn } from './deal';
import type { Outcome, Result } from './results';

export type InputSource = 'tilt' | 'button' | 'key';

export interface SessionConfig {
  secondsPerCard: SecondsPerCard;
  turnSeconds: TurnSeconds; // counts only without named players
  jeda: boolean;
  jawaban: boolean; // stop on the answer after benar and waktu abis
  players: readonly string[];
}

export const HITUNG_MS = 3000;
export const KILAS_MS = 800;
export const POSE_HOLD_MS = 600;
export const JEDA_AFTER_NEUTRAL_MS = 1500;
export const JEDA_NO_SENSOR_MS = 3000;
export const JEDA_UPRIGHT_MS = 3000; // upright this long without a break ends a cover, if fresh or near the base
export const JEDA_AWAY_MS = 1000; // not upright this long in one stretch: the phone has been seated anew
export const TAP_DEAF_MS = 400; // how long the second tap of a double tap does nothing on what the first one led to
export const LAST_TICKS = 10;
export const TURN_MIN_MS = 5000; // with less card time than this left, the turn is over

export interface Sense {
  sensor: boolean;
  upright: boolean;
  nearNeutral: boolean;
  nearBase: boolean; // near the neutral this seating started from
}

export type Phase =
  | { name: 'siap'; since: number }
  | { name: 'hitung'; endsAt: number }
  | { name: 'kartu'; since: number; endsAt: number | null; uncovered?: true } // `uncovered`: by a tap or a key
  | { name: 'kilas'; outcome: Outcome; via: InputSource | 'timer'; endsAt: number }
  | { name: 'jeda'; wait: 'time'; since: number; endsAt: number }
  | {
      name: 'jeda';
      wait: 'neutral' | 'pose';
      since: number;
      uprightSince: number | null; // not before `since`; null while the phone is not upright
      lostSince: number | null; // since when the phone is not upright; null while it is
      fresh: boolean; // it was not upright for JEDA_AWAY_MS in one stretch during this cover
      endsAt: number | null;
    }
  | { name: 'jawaban' }
  | { name: 'rekap' };

export interface SessionState {
  readonly config: SessionConfig;
  readonly phase: Phase;
  readonly pile: readonly PileCard[]; // not dealt yet
  readonly current: PileCard | null; // in play, or the one just resolved
  readonly resume: { remainingMs: number | null } | null; // set while `current` is waiting to be shown again
  readonly results: readonly Result[];
  readonly turn: number; // index into config.players; 0 when there are none
  readonly turnLeftMs: number | null; // card time this turn still has; null without a limit
  readonly handover: boolean; // without named players: the turn before this one ran out, so the phone changes hands
  readonly sense: Sense;
  readonly calibrated: boolean; // a neutral has been asked for, so the pose has to be near it
  readonly poseSince: number | null; // null while in the pose too, when it has to be taken again
  readonly posedThisCard: boolean; // the pose was seen while the latest card was showing
  readonly cued: number | null; // last whole second announced in this phase
}

export type SessionEvent =
  | { type: 'tick'; now: number }
  | { type: 'sense'; now: number; sense: Sense }
  | { type: 'benar'; now: number; source: InputSource }
  | { type: 'lewat'; now: number; source: InputSource }
  | { type: 'lanjut'; now: number }
  | { type: 'udahan'; now: number }
  | { type: 'hidden'; now: number };

export type Cue = 'tick' | 'benar' | 'lewat' | 'waktu-abis';
export type Effect = { type: 'cue'; cue: Cue } | { type: 'calibrate'; as: 'base' | 'drift' };

type StepResult = { state: SessionState; effects: Effect[] };
type PhaseOf<N extends Phase['name']> = Extract<Phase, { name: N }>;
// `udahan` ends the session from every phase, so `step` handles it before looking at what else the phase does.
type PhaseEvent = Exclude<SessionEvent, { type: 'udahan' }>;

// Forgets a pose held until now: only leaving it and coming back counts as held again.
const POSE_FORGOTTEN = { poseSince: null } as const;

export function createSession(pile: readonly PileCard[], config: SessionConfig, now: number): SessionState {
  const turn = nextTurn(pile, config.players, 0);
  return {
    config,
    phase: turn === null ? { name: 'rekap' } : { name: 'siap', since: now },
    pile,
    current: null,
    resume: null,
    results: [],
    turn: turn ?? 0,
    turnLeftMs: turnBudgetMs(config),
    handover: false,
    sense: { sensor: false, upright: false, nearNeutral: false, nearBase: false },
    calibrated: false,
    poseSince: null,
    posedThisCard: false,
    cued: null,
  };
}

export function step(state: SessionState, event: SessionEvent): StepResult {
  const { phase } = state;
  if (phase.name === 'rekap') return only(state);
  if (event.type === 'udahan') {
    // On a phone held upright this button lies where the one that started the round was.
    const isDeaf = phase.name === 'siap' && justCameUp(phase, event.now);
    return only(isDeaf ? state : { ...state, phase: { name: 'rekap' } });
  }

  const sensed = event.type === 'sense' ? withSense(state, event.sense, event.now) : state;
  switch (phase.name) {
    case 'siap':
      return inSiap(sensed, phase, event);
    case 'hitung':
      return inHitung(sensed, phase, event);
    case 'kartu':
      return inKartu(sensed, phase, event);
    case 'kilas':
      return inKilas(sensed, phase, event);
    case 'jeda':
      return inJeda(sensed, phase, event);
    case 'jawaban':
      return inJawaban(sensed, event);
    default:
      return unhandled(phase);
  }
}

export function currentPlayer(state: SessionState): string | null {
  return state.config.players[state.turn] ?? null;
}

/** The card time one turn gets: `secondsPerCard` with named players, `turnSeconds` without. Null: no limit. */
export function turnBudgetMs(config: SessionConfig): number | null {
  const seconds = config.players.length > 0 ? config.secondsPerCard : config.turnSeconds;
  return seconds === null ? null : seconds * 1000;
}

export function hasNext(state: SessionState): boolean {
  return nextTurn(state.pile, state.config.players, state.turn + 1) !== null;
}

// In the order they came up, not shuffled: the caller shuffles before starting a new session with them.
export function unguessed(state: SessionState): PileCard[] {
  const { current, results, pile } = state;
  const missed = results.filter((result) => result.outcome !== 'benar').map((result) => result.card);
  const inPlay = current !== null && !results.some((result) => result.card.key === current.key) ? [current] : [];
  return [...missed, ...inPlay, ...pile];
}

function inSiap(state: SessionState, phase: PhaseOf<'siap'>, event: PhaseEvent): StepResult {
  switch (event.type) {
    case 'lanjut':
      return justCameUp(phase, event.now) ? only(state) : startCountdown(state, event.now);
    case 'sense':
    case 'tick':
      return poseHeld(state, phase.since, event.now) ? startCountdown(state, event.now) : only(state);
    case 'hidden':
      return only(state.poseSince === null ? state : { ...state, ...POSE_FORGOTTEN });
    case 'benar':
    case 'lewat':
      return only(state);
    default:
      return unhandled(event);
  }
}

function inHitung(state: SessionState, phase: PhaseOf<'hitung'>, event: PhaseEvent): StepResult {
  switch (event.type) {
    case 'tick':
      if (event.now < phase.endsAt) return announce(state, phase.endsAt - event.now);
      return { state: showCard(withCalibration(state), event.now), effects: [{ type: 'calibrate', as: 'base' }] };
    case 'hidden':
      return only(toSiap(state, event.now, POSE_FORGOTTEN));
    case 'sense':
    case 'benar':
    case 'lewat':
    case 'lanjut':
      return only(state);
    default:
      return unhandled(event);
  }
}

function inKartu(state: SessionState, phase: PhaseOf<'kartu'>, event: PhaseEvent): StepResult {
  switch (event.type) {
    case 'benar':
    case 'lewat':
      // The tap that took the cover away may have a second one behind it. A tilt never does.
      if (phase.uncovered && event.source !== 'tilt' && justCameUp(phase, event.now)) return only(state);
      return resolve(state, phase, event.type, event.source, event.now);
    case 'tick':
      if (phase.endsAt === null) return only(state);
      if (event.now < phase.endsAt) return announce(state, phase.endsAt - event.now);
      return resolve(state, phase, 'waktu-abis', 'timer', event.now);
    case 'hidden': {
      if (phase.endsAt !== null && event.now >= phase.endsAt) {
        // The time ran out with no tick to report it yet: the page is hidden during the flash instead.
        const flash = resolve(state, phase, 'waktu-abis', 'timer', event.now);
        return { state: step(flash.state, event).state, effects: flash.effects };
      }
      const remainingMs = phase.endsAt === null ? null : phase.endsAt - event.now;
      const turnLeftMs = turnLeftAfter(state, phase, event.now);
      return only(toSiap(state, event.now, { ...POSE_FORGOTTEN, turnLeftMs, resume: { remainingMs } }));
    }
    case 'sense':
      return only(state.posedThisCard || !isPosed(state) ? state : { ...state, posedThisCard: true });
    case 'lanjut':
      return only(state);
    default:
      return unhandled(event);
  }
}

function inKilas(state: SessionState, phase: PhaseOf<'kilas'>, event: PhaseEvent): StepResult {
  switch (event.type) {
    case 'tick':
      return only(event.now >= phase.endsAt ? afterFlash(state, phase, event.now, false) : state);
    case 'hidden':
      return only(afterFlash(state, phase, event.now, true));
    case 'sense':
    case 'benar':
    case 'lewat':
    case 'lanjut':
      return only(state);
    default:
      return unhandled(event);
  }
}

function inJeda(state: SessionState, phase: PhaseOf<'jeda'>, event: PhaseEvent): StepResult {
  const { now } = event;
  switch (event.type) {
    case 'lanjut': {
      const ended = endJeda(state, phase, now, 'base');
      const { phase: shown } = ended.state;
      if (shown.name !== 'kartu') return ended;
      return { ...ended, state: { ...ended.state, phase: { ...shown, uncovered: true } } };
    }
    case 'tick':
      if (phase.endsAt !== null && now >= phase.endsAt) return endJeda(state, phase, now, 'drift');
      return checkJedaPose(state, phase, now);
    case 'sense':
      if (!state.sense.sensor && phase.endsAt === null) {
        return only({ ...state, phase: timedJeda(phase.since, now) });
      }
      return checkJedaPose(state, phase, now);
    case 'hidden':
      return only(toSiap(state, now, POSE_FORGOTTEN));
    case 'benar':
    case 'lewat':
      return only(state);
    default:
      return unhandled(event);
  }
}

function inJawaban(state: SessionState, event: PhaseEvent): StepResult {
  switch (event.type) {
    case 'lanjut':
      return only(passTurn(state, event.now));
    case 'tick':
    case 'sense':
    case 'benar':
    case 'lewat':
    case 'hidden':
      return only(state);
    default:
      return unhandled(event);
  }
}

function justCameUp(phase: { since: number }, now: number): boolean {
  return now - phase.since < TAP_DEAF_MS;
}

function startCountdown(state: SessionState, now: number): StepResult {
  return {
    state: { ...state, phase: { name: 'hitung', endsAt: now + HITUNG_MS }, cued: HITUNG_MS / 1000 },
    effects: [{ type: 'cue', cue: 'tick' }],
  };
}

function announce(state: SessionState, remainingMs: number): StepResult {
  const second = Math.ceil(remainingMs / 1000);
  if (second > LAST_TICKS || second === state.cued) return only(state);
  return { state: { ...state, cued: second }, effects: [{ type: 'cue', cue: 'tick' }] };
}

function showCard(state: SessionState, now: number): SessionState {
  const { config, turnLeftMs, resume } = state;
  // The hand-over lasts until here, since a page hidden during the countdown goes back to the ready screen.
  const shown = { handover: false, posedThisCard: isPosed(state) };
  if (resume !== null) {
    const endsAt = resume.remainingMs === null ? null : now + resume.remainingMs;
    return enter(state, { name: 'kartu', since: now, endsAt }, { ...shown, resume: null });
  }
  const drawn = drawFor(state.pile, currentPlayer(state));
  // Every way here has already checked that this player can receive a card.
  if (drawn === null) return enter(state, { name: 'rekap' });
  const cardMs = newCardMs(config, turnLeftMs);
  const endsAt = cardMs === null ? null : now + cardMs;
  return enter(state, { name: 'kartu', since: now, endsAt }, { ...shown, current: drawn.card, pile: drawn.rest });
}

/** How long a new card lasts: its own timer or what the turn has left, whichever is shorter. Null: no limit. */
export function newCardMs(config: SessionConfig, turnLeftMs: number | null): number | null {
  const cardMs = config.secondsPerCard === null ? null : config.secondsPerCard * 1000;
  const limits = [cardMs, turnLeftMs].filter((ms) => ms !== null);
  return limits.length === 0 ? null : Math.min(...limits);
}

// Only a card on the screen takes time off the turn, so it is counted when the card leaves.
function turnLeftAfter({ turnLeftMs }: SessionState, phase: PhaseOf<'kartu'>, now: number): number | null {
  return turnLeftMs === null ? null : Math.max(0, turnLeftMs - (now - phase.since));
}

function isTurnSpent({ turnLeftMs }: SessionState): boolean {
  return turnLeftMs !== null && turnLeftMs < TURN_MIN_MS;
}

function resolve(
  state: SessionState,
  phase: PhaseOf<'kartu'>,
  outcome: Outcome,
  via: InputSource | 'timer',
  now: number,
): StepResult {
  if (state.current === null) return only(state); // `kartu` always has a card
  const result: Result = { card: state.current, outcome, player: currentPlayer(state) };
  return {
    state: enter(
      state,
      { name: 'kilas', outcome, via, endsAt: now + KILAS_MS },
      { results: [...state.results, result], turnLeftMs: turnLeftAfter(state, phase, now) },
    ),
    effects: [{ type: 'cue', cue: outcome }],
  };
}

function afterFlash(state: SessionState, flash: PhaseOf<'kilas'>, now: number, pageHidden: boolean): SessionState {
  const { config } = state;
  const isNamed = config.players.length > 0;
  const isLewat = flash.outcome === 'lewat';
  const turnEnds = isTurnSpent(state) || (isNamed && !isLewat);
  // With named players the phone is handed over on the answer, so it shows whenever the turn ends.
  const showsAnswer = isNamed ? turnEnds : config.jawaban && !isLewat;
  if (showsAnswer) return enter(state, { name: 'jawaban' });
  // Without named players an empty pile leaves no turn to pass to, so this ends the session.
  if (turnEnds || drawFor(state.pile, currentPlayer(state)) === null) return passTurn(state, now);
  if (pageHidden) return toSiap(state, now, { ...POSE_FORGOTTEN, current: null });
  if (!config.jeda) return showCard(state, now);
  const jeda = startJeda(state, flash.via, now);
  // A forgotten pose that is still held counts again from here, or this wait would never end.
  const countsAgain = jeda.wait === 'pose' && isPosed(state);
  const poseSince = countsAgain ? (state.poseSince ?? now) : state.poseSince;
  return enter(state, jeda, { current: null, poseSince });
}

function startJeda(state: SessionState, via: InputSource | 'timer', now: number): PhaseOf<'jeda'> {
  const { sense, posedThisCard } = state;
  // A device that lies or stands on a table never takes the pose, so waiting for it would not end.
  if (!sense.sensor || !posedThisCard) return timedJeda(now, now);
  const seen = { uprightSince: sense.upright ? now : null, lostSince: sense.upright ? null : now, fresh: false };
  switch (via) {
    case 'tilt':
    case 'timer':
      return {
        name: 'jeda',
        wait: 'neutral',
        since: now,
        ...seen,
        endsAt: isPosed(state) ? now + JEDA_AFTER_NEUTRAL_MS : null,
      };
    case 'button':
    case 'key':
      return { name: 'jeda', wait: 'pose', since: now, ...seen, endsAt: null };
    default:
      return unhandled(via);
  }
}

function timedJeda(since: number, now: number): PhaseOf<'jeda'> {
  return { name: 'jeda', wait: 'time', since, endsAt: now + JEDA_NO_SENSOR_MS };
}

// Every cover ends here. A phone that is upright by then is measured again, since neutral drifts over a long
// turn and moves when the holder does; a cover that only waits for time says nothing about where the phone is.
// What is measured is a new base when the phone was seated anew, whatever `as` says.
function endJeda(state: SessionState, phase: PhaseOf<'jeda'>, now: number, as: 'base' | 'drift'): StepResult {
  const shown = showCard(state, now);
  if (phase.wait === 'time' || !state.sense.upright) return only(shown);
  return { state: shown, effects: [{ type: 'calibrate', as: phase.fresh ? 'base' : as }] };
}

function checkJedaPose(state: SessionState, phase: PhaseOf<'jeda'>, now: number): StepResult {
  if (phase.wait === 'time') return only(state);
  const { sensor, upright, nearBase } = state.sense;
  const uprightSince = upright ? (phase.uprightSince ?? now) : null;
  const lostSince = upright ? null : (phase.lostSince ?? now);
  // Judged from the old `lostSince`, since the reading that ends a stretch may be the first to show how long it was.
  const fresh = phase.fresh || (phase.lostSince !== null && now - phase.lostSince >= JEDA_AWAY_MS);
  const isUprightLong = uprightSince !== null && now - uprightSince >= JEDA_UPRIGHT_MS;
  // A nod that is held is upright and still as well, so that alone does not make it a new posture.
  const isSeated = isUprightLong && (fresh || nearBase);
  if (isSeated || (phase.wait === 'pose' && poseHeld(state, phase.since, now))) {
    return endJeda(state, { ...phase, fresh }, now, 'drift');
  }
  let { endsAt } = phase;
  // Without a sensor nothing can restart the time near neutral, so what is left of it runs out.
  if (phase.wait === 'neutral' && sensor) {
    // Away from neutral the friends may not be the ones who see the screen, so the time starts over.
    endsAt = isPosed(state) ? (endsAt ?? now + JEDA_AFTER_NEUTRAL_MS) : null;
  }
  const isSame =
    uprightSince === phase.uprightSince &&
    lostSince === phase.lostSince &&
    fresh === phase.fresh &&
    endsAt === phase.endsAt;
  return only(isSame ? state : { ...state, phase: { ...phase, uprightSince, lostSince, fresh, endsAt } });
}

function passTurn(state: SessionState, now: number): SessionState {
  const turn = nextTurn(state.pile, state.config.players, state.turn + 1);
  if (turn === null) return enter(state, { name: 'rekap' });
  const isNamed = state.config.players.length > 0;
  const handover = !isNamed && isTurnSpent(state);
  // Without named players this may be only the way from the answer to the next card of the same turn.
  if (!isNamed && !handover) return toSiap(state, now, { turn, current: null });
  // The phone changes hands, so the previous holder's pose does not count.
  const turnLeftMs = turnBudgetMs(state.config);
  return toSiap(state, now, { ...POSE_FORGOTTEN, turn, turnLeftMs, handover, current: null });
}

function toSiap(state: SessionState, now: number, changes: Partial<SessionState> = {}): SessionState {
  return enter(state, { name: 'siap', since: now }, changes);
}

function enter(state: SessionState, phase: Phase, changes: Partial<SessionState> = {}): SessionState {
  return { ...state, ...changes, phase, cued: null };
}

function withSense(state: SessionState, reading: Sense, now: number): SessionState {
  const { sensor } = reading;
  // Without a sensor the other readings mean nothing.
  const sense: Sense = {
    sensor,
    upright: sensor && reading.upright,
    nearNeutral: sensor && reading.nearNeutral,
    nearBase: sensor && reading.nearBase,
  };
  const last = state.sense;
  const next = { ...state, sense };
  const posedSince = isPosed(state) ? state.poseSince : now;
  const poseSince = isPosed(next) ? posedSince : null;
  const isSame =
    last.sensor === sensor &&
    last.upright === sense.upright &&
    last.nearNeutral === sense.nearNeutral &&
    last.nearBase === sense.nearBase;
  return isSame && poseSince === state.poseSince ? state : { ...next, poseSince };
}

// From here on the pose is judged against the neutral, which can end it on the spot.
function withCalibration(state: SessionState): SessionState {
  const next = { ...state, calibrated: true };
  return isPosed(next) ? next : { ...next, ...POSE_FORGOTTEN };
}

// On the forehead: upright, and near the neutral once there is one. A lowered phone can still be upright.
function isPosed({ sense, calibrated }: SessionState): boolean {
  return sense.sensor && sense.upright && (!calibrated || sense.nearNeutral);
}

function poseHeld(state: SessionState, since: number, now: number): boolean {
  const { poseSince } = state;
  if (!isPosed(state) || poseSince === null) return false;
  return now - Math.max(poseSince, since) >= POSE_HOLD_MS;
}

function only(state: SessionState): StepResult {
  return { state, effects: [] };
}

function unhandled(value: never): never {
  throw new Error(`unhandled: ${JSON.stringify(value)}`);
}
