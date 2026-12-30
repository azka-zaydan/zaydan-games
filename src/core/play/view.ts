import { HITUNG_MS, unguessed, type SessionState } from '../session/machine';
import type { TiltMeans } from '../settings';

export type SensorAccess = 'granted' | 'denied' | 'unsupported';
export type SensorNote = 'denied' | 'silent' | null;
export type AnswerHint = 'nunduk' | 'dongak' | 'keys' | 'buttons' | null;
export type AnswerLine = `play.jawaban.${'tap' | 'click'}${'' | '.last'}`;

// How long a sensor may take to report before it is taken to be silent.
export const SENSOR_WAIT_MS = 1500;

export function countdown(session: SessionState, now: number): number | null {
  const { phase } = session;
  if (phase.name !== 'hitung') return null;
  return clamp(Math.ceil((phase.endsAt - now) / 1000), 1, HITUNG_MS / 1000);
}

// The share of the card's time that is left.
export function timerFraction(session: SessionState, now: number): number | null {
  const { phase, config } = session;
  if (phase.name !== 'kartu' || phase.endsAt === null || config.secondsPerCard === null) return null;
  return clamp((phase.endsAt - now) / (config.secondsPerCard * 1000), 0, 1);
}

// Cards that never got a result.
export function unseenCount(session: SessionState): number {
  const missed = session.results.filter((result) => result.outcome !== 'benar').length;
  return unguessed(session).length - missed;
}

export function sensorNote(access: SensorAccess, sensorLive: boolean, sinceStartMs: number): SensorNote {
  if (access === 'denied') return 'denied';
  if (sensorLive || isPending(access, sensorLive, sinceStartMs)) return null;
  return 'silent';
}

// How to tell the player to answer.
export function answerHint(input: {
  access: SensorAccess;
  sensorLive: boolean;
  sinceStartMs: number;
  tiltOff: boolean;
  tiltMeans: TiltMeans;
  finePointer: boolean;
}): AnswerHint {
  const { access, sensorLive, sinceStartMs, tiltOff, tiltMeans, finePointer } = input;
  if (isPending(access, sensorLive, sinceStartMs)) return null;
  if (sensorLive && !tiltOff) return tiltMeans === 'nunduk-benar' ? 'nunduk' : 'dongak';
  return finePointer ? 'keys' : 'buttons';
}

// What a tap on the answer screen leads to, as a key of the dictionary.
export function answerLine(hasMore: boolean, mouseOnly: boolean): AnswerLine {
  if (mouseOnly) return hasMore ? 'play.jawaban.click' : 'play.jawaban.click.last';
  return hasMore ? 'play.jawaban.tap' : 'play.jawaban.tap.last';
}

function isPending(access: SensorAccess, sensorLive: boolean, sinceStartMs: number): boolean {
  return access !== 'denied' && !sensorLive && sinceStartMs <= SENSOR_WAIT_MS;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
