import type { Sensitivity } from './tilt/trigger';

export type SecondsPerCard = 30 | 60 | 90 | 120 | null; // null: no timer
export type TurnSeconds = 60 | 90 | 120 | null; // null: a turn lasts as long as the holder likes
export type TiltMeans = 'nunduk-benar' | 'dongak-benar';
export type TiltSetting = Sensitivity | 'mati'; // 'mati': tilt never resolves a card, buttons only
export type CardsEach = 0 | 3 | 4 | 5; // secret cards each player writes; 0: nobody writes

export interface Settings {
  secondsPerCard: SecondsPerCard;
  turnSeconds: TurnSeconds;
  jeda: boolean;
  jawaban: boolean;
  named: boolean;
  cardsEach: CardsEach;
  sensitivity: TiltSetting;
  tiltMeans: TiltMeans;
  fullscreen: boolean;
  sound: boolean;
  vibrate: boolean;
  gifMotion: boolean; // whether a GIF on a card moves
}

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  secondsPerCard: 60,
  turnSeconds: null,
  jeda: true,
  jawaban: false,
  named: false,
  cardsEach: 3,
  sensitivity: 'normal',
  tiltMeans: 'nunduk-benar',
  fullscreen: true,
  sound: true,
  vibrate: true,
  gifMotion: true,
});

type Guard<T> = (value: unknown) => value is T;

function oneOf<T>(...allowed: readonly T[]): Guard<T> {
  return (value): value is T => (allowed as readonly unknown[]).includes(value);
}

const flag = oneOf(true, false);

const ALLOWED: { [K in keyof Settings]: Guard<Settings[K]> } = {
  secondsPerCard: oneOf<SecondsPerCard>(30, 60, 90, 120, null),
  turnSeconds: oneOf<TurnSeconds>(60, 90, 120, null),
  jeda: flag,
  jawaban: flag,
  named: flag,
  cardsEach: oneOf<CardsEach>(0, 3, 4, 5),
  sensitivity: oneOf<TiltSetting>('sensitif', 'normal', 'kalem', 'mati'),
  tiltMeans: oneOf<TiltMeans>('nunduk-benar', 'dongak-benar'),
  fullscreen: flag,
  sound: flag,
  vibrate: flag,
  gifMotion: flag,
};

function take<K extends keyof Settings>(settings: Settings, key: K, value: unknown): void {
  if (ALLOWED[key](value)) settings[key] = value;
}

export function sanitizeSettings(value: unknown): Settings {
  const settings: Settings = { ...DEFAULT_SETTINGS };
  if (typeof value !== 'object' || value === null) return settings;
  const stored = value as Record<string, unknown>;
  for (const key of Object.keys(ALLOWED) as (keyof Settings)[]) take(settings, key, stored[key]);
  return settings;
}
