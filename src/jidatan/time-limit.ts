// Limits on how long something is waited for. The network and the timers arrive as arguments.
import type { After } from './clip-player';

export interface LimitDeps<Timer> {
  fetch: typeof fetch;
  setTimeout: (run: () => void, ms: number) => Timer;
  clearTimeout: (timer: Timer) => void;
}

/** Resolves once `waited` has settled either way, or after `ms`. Never rejects. */
export function settledWithin(waited: Promise<unknown>, ms: number, after: After): Promise<void> {
  return new Promise((resolve) => {
    const stopTimer = after(ms, resolve);
    const end = () => {
      stopTimer();
      resolve();
    };
    waited.then(end, end);
  });
}

/** Aborts a request whose whole answer, the body included, is not in after `ms`. A `signal` of the caller aborts it as well. */
export function withTimeLimit<Timer>(ms: number, deps: LimitDeps<Timer>): typeof fetch {
  return async (input, init) => {
    // Not `AbortSignal.timeout`, which older browsers do not have.
    const limit = new AbortController();
    const giveUp = () => limit.abort();
    const timer = deps.setTimeout(giveUp, ms);
    // Nor `AbortSignal.any`.
    const caller = init?.signal;
    if (caller?.aborted) giveUp();
    caller?.addEventListener('abort', giveUp);
    try {
      const response = await deps.fetch(input, { ...init, signal: limit.signal });
      // The body is read here, since it can stall as well after the status is in.
      return new Response(await response.blob(), response);
    } finally {
      deps.clearTimeout(timer);
      caller?.removeEventListener('abort', giveUp);
    }
  };
}
