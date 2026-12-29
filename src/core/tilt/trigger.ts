export type Sensitivity = 'sensitif' | 'normal' | 'kalem';

export interface Thresholds {
  down: number;
  up: number;
}

export const THRESHOLDS: Record<Sensitivity, Thresholds> = {
  sensitif: { down: -25, up: 22 },
  normal: { down: -35, up: 30 },
  kalem: { down: -45, up: 38 },
};

export const HOLD_MS = 80;
export const LOCK_MS = 800;
export const REARM_DEG = 15;

export type TiltDirection = 'down' | 'up';

export type TriggerState =
  | { name: 'waiting' }
  | { name: 'armed' }
  | { name: 'holding'; direction: TiltDirection; since: number }
  | { name: 'locked'; until: number };

export const TRIGGER_START: TriggerState = { name: 'waiting' };

interface TriggerStep {
  state: TriggerState;
  fired: TiltDirection | null;
}

function beyond(rel: number, thresholds: Thresholds): TiltDirection | null {
  if (rel < thresholds.down) return 'down';
  if (rel > thresholds.up) return 'up';
  return null;
}

// rel is the tilt minus the player's neutral tilt.
export function stepTrigger(state: TriggerState, t: number, rel: number, thresholds: Thresholds): TriggerStep {
  const near = Math.abs(rel) <= REARM_DEG;
  const direction = beyond(rel, thresholds);
  const stay: TriggerStep = { state, fired: null };
  const to = (next: TriggerState): TriggerStep => ({ state: next, fired: null });

  switch (state.name) {
    case 'waiting':
      return near ? to({ name: 'armed' }) : stay;
    case 'armed':
      return direction ? to({ name: 'holding', direction, since: t }) : stay;
    case 'holding':
      if (!direction) return to({ name: 'armed' });
      if (direction !== state.direction) return to({ name: 'holding', direction, since: t });
      if (t - state.since < HOLD_MS) return stay;
      return { state: { name: 'locked', until: t + LOCK_MS }, fired: direction };
    case 'locked':
      return t >= state.until && near ? to({ name: 'armed' }) : stay;
  }
}
