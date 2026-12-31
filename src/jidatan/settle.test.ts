import { expect, it } from 'vitest';
import { TAP_DEAF_MS } from '../core/session/machine';
import { SETTLE_MS, settleGate } from './settle';

function gateAt(start: number) {
  const clock = { now: start };
  return { clock, gate: settleGate(() => clock.now) };
}

it('lets a tap through before anything has changed', () => {
  expect(gateAt(0).gate.settled()).toBe(true);
});

it('is deaf from a change until exactly SETTLE_MS after it', () => {
  const { clock, gate } = gateAt(1000);
  gate.turn();
  expect(gate.settled()).toBe(false);
  clock.now = 1000 + SETTLE_MS - 1;
  expect(gate.settled()).toBe(false);
  clock.now = 1000 + SETTLE_MS;
  expect(gate.settled()).toBe(true);
});

it('starts over at a second change', () => {
  const { clock, gate } = gateAt(1000);
  gate.turn();
  clock.now = 1300;
  gate.turn();
  clock.now = 1300 + SETTLE_MS - 1;
  expect(gate.settled()).toBe(false);
  clock.now = 1300 + SETTLE_MS;
  expect(gate.settled()).toBe(true);
});

it('is deaf for as long as the ready screen of a round is', () => {
  expect(SETTLE_MS).toBe(TAP_DEAF_MS);
});
