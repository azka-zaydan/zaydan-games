import type { CardMedia, GifProvider } from '../deck/types';
import { GIF_PROVIDERS, type Clip } from '../media/gif';
import { isStored } from '../media/refs';
import { nextTurn } from '../session/deal';
import {
  HITUNG_MS,
  JEDA_UPRIGHT_MS,
  newCardMs,
  turnBudgetMs,
  unguessed,
  type SessionState,
} from '../session/machine';
import type { TiltMeans } from '../settings';

export type SensorAccess = 'granted' | 'denied' | 'unsupported';
export type SensorNote = 'denied' | 'silent' | null;
export type AnswerHint = 'nunduk' | 'dongak' | 'keys' | 'buttons' | null;
/** What the stage shows beside a card's text. */
export type Visual = { kind: 'image'; url: string } | { kind: 'clip'; clip: Clip; moving: boolean };
export type AnswerLine = `play.jawaban.${'tap' | 'click'}${'' | '.named' | '.last'}`;

// How long a sensor may take to report before it is taken to be silent.
export const SENSOR_WAIT_MS = 1500;

export function countdown(session: SessionState, now: number): number | null {
  const { phase } = session;
  if (phase.name !== 'hitung') return null;
  return clamp(Math.ceil((phase.endsAt - now) / 1000), 1, HITUNG_MS / 1000);
}

// The share that is left of the time the first card of a turn gets. A later card that gets only what is left of the
// turn starts with less than a full share.
export function timerFraction(session: SessionState, now: number): number | null {
  const { phase, config } = session;
  const fullMs = newCardMs(config, turnBudgetMs(config));
  if (phase.name !== 'kartu' || phase.endsAt === null || fullMs === null) return null;
  return clamp((phase.endsAt - now) / fullMs, 0, 1);
}

/** A waiting cover that has seen the phone upright for JEDA_UPRIGHT_MS and still does not end. */
export function coverStuck({ phase }: SessionState, now: number): boolean {
  if (phase.name !== 'jeda' || phase.wait === 'time') return false;
  return phase.uprightSince !== null && now - phase.uprightSince >= JEDA_UPRIGHT_MS;
}

// Cards that never got a result.
export function unseenCount(session: SessionState): number {
  const missed = session.results.filter((result) => result.outcome !== 'benar').length;
  return unguessed(session).length - missed;
}

/**
 * The media of the cards that came up, each once, in the order they came up. The card in play joins them when the
 * session is over: everyone has seen it by then, whether it got a result or not.
 */
export function shownMedia(session: SessionState): CardMedia[] {
  const shown = new Map<string, CardMedia>();
  const media = session.results.map((result) => result.card.media);
  // `current` is only ever set by showing the card.
  if (session.phase.name === 'rekap') media.push(session.current?.media);
  for (const one of media) {
    if (!one) continue;
    const key = pictureKey(one);
    if (!shown.has(key)) shown.set(key, one);
  }
  return [...shown.values()];
}

/** The providers of the GIF cards that came up, each once, in the order of GIF_PROVIDERS. Same cards as `shownMedia`. */
export function shownProviders(session: SessionState): GifProvider[] {
  const shown = shownMedia(session);
  return GIF_PROVIDERS.filter((provider) => shown.some((media) => media.kind === 'gif' && media.provider === provider));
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

// Who holds the phone after a card that ends the turn, which is what the answer screen follows. A card passed with
// lewat only does so once the time of the turn is gone; until then the same player goes on. Null without named
// players and when nobody is next.
export function nextPlayer(session: SessionState): string | null {
  const { pile, config, turn } = session;
  const next = nextTurn(pile, config.players, turn + 1);
  // Without players `next` still counts cards, and the empty list has no name for it.
  return next === null ? null : (config.players[next] ?? null);
}

// What a tap on the answer screen leads to, as a key of the dictionary. `next` is who gets the phone, if anyone does.
export function answerLine(hasMore: boolean, mouseOnly: boolean, next: string | null = null): AnswerLine {
  const line = mouseOnly ? 'play.jawaban.click' : 'play.jawaban.tap';
  if (!hasMore) return `${line}.last`;
  return next === null ? line : `${line}.named`;
}

/** The same for two cards exactly when they show the same picture. */
function pictureKey(media: CardMedia): string {
  if (isStored(media)) return `stored:${media.mediaId}`;
  return media.kind === 'preset' ? `preset:${media.file}` : `${media.provider}:${media.id}`;
}

function isPending(access: SensorAccess, sensorLive: boolean, sinceStartMs: number): boolean {
  return access !== 'denied' && !sensorLive && sinceStartMs <= SENSOR_WAIT_MS;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
