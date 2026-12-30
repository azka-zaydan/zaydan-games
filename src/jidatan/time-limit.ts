// A `fetch` that gives up after a while. What it is made of arrives through `LimitDeps`.

export interface LimitDeps<Timer> {
  fetch: typeof fetch;
  setTimeout: (run: () => void, ms: number) => Timer;
  clearTimeout: (timer: Timer) => void;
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
