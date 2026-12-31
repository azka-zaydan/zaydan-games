// The second tap of a double tap lands on whatever has taken the place of what the first one hit.

/** How long such a button is deaf after it came up. */
export const SETTLE_MS = 400;

export interface SettleGate {
  turn(): void; // what is under the finger has just changed
  settled(): boolean; // whether a tap is meant for what is there now
}

/** `now` gives monotonic milliseconds. */
export function settleGate(now: () => number): SettleGate {
  let turnedAt = -Infinity;
  return {
    turn() {
      turnedAt = now();
    },
    settled: () => now() - turnedAt >= SETTLE_MS,
  };
}
