// A `fetch` that gives up after a while. What it is made of arrives through `LimitDeps`.

export interface LimitDeps<Timer> {
  fetch: typeof fetch;
  setTimeout: (run: () => void, ms: number) => Timer;
  clearTimeout: (timer: Timer) => void;
}

/** Aborts a request whose whole answer, the body included, is not in after `ms`. */
export function withTimeLimit<Timer>(ms: number, deps: LimitDeps<Timer>): typeof fetch {
  return async (input, init) => {
    // Not `AbortSignal.timeout`, which older browsers do not have.
    const limit = new AbortController();
    const timer = deps.setTimeout(() => limit.abort(), ms);
    try {
      const response = await deps.fetch(input, { ...init, signal: limit.signal });
      // The body is read here, since it can stall as well after the status is in.
      return new Response(await response.blob(), response);
    } finally {
      deps.clearTimeout(timer);
    }
  };
}
