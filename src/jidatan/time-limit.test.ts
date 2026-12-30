import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settledWithin, withTimeLimit } from './time-limit';

const URL_ASKED = 'https://example.com/x';

/** Rejects once `signal` gives the request up, as `fetch` does. */
const untilAborted = (signal: AbortSignal | null | undefined) =>
  new Promise<never>((_, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason));
  });

function limited(send: typeof fetch) {
  return withTimeLimit(10_000, {
    fetch: send,
    setTimeout: (run, ms) => setTimeout(run, ms),
    clearTimeout: (timer) => clearTimeout(timer),
  });
}

/** What became of `asked`, without waiting for it. */
function watch(asked: Promise<unknown>) {
  const seen = { state: 'waiting' };
  asked.then(
    () => (seen.state = 'answered'),
    (error: unknown) => (seen.state = error instanceof DOMException ? error.name : 'another error'),
  );
  return seen;
}

describe('settledWithin', () => {
  /** A timer that goes off when the test says so. */
  function setUp(waited: Promise<unknown>) {
    const timer = { ms: 0, fire: () => {}, stopped: 0 };
    const seen = { done: false };
    void settledWithin(waited, 3000, (ms, run) => {
      Object.assign(timer, { ms, fire: run });
      return () => (timer.stopped += 1);
    }).then(() => (seen.done = true));
    return { timer, seen };
  }
  const turn = () => new Promise((resolve) => setImmediate(resolve));

  it('stops waiting for what never settles once the time is up', async () => {
    const { timer, seen } = setUp(new Promise(() => {}));
    await turn();
    expect(timer.ms).toBe(3000);
    expect(seen.done).toBe(false);
    timer.fire();
    await turn();
    expect(seen.done).toBe(true);
  });

  it.each([
    ['an answer', () => Promise.resolve(1)],
    ['a failure', () => Promise.reject(new Error('no'))],
  ])('ends with %s in time, and stops its timer', async (_, make) => {
    const { timer, seen } = setUp(make());
    await turn();
    expect(seen.done).toBe(true);
    expect(timer.stopped).toBe(1);
  });
});

describe('withTimeLimit', () => {
  // The rest stays real, since a body is read with the help of other timers.
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  const settle = () => new Promise((resolve) => setImmediate(resolve));

  it('gives up when the headers never arrive', async () => {
    const seen = watch(limited((_, init) => untilAborted(init?.signal))(URL_ASKED));
    vi.advanceTimersByTime(9999);
    await settle();
    expect(seen.state).toBe('waiting');
    vi.advanceTimersByTime(1);
    await vi.waitFor(() => expect(seen.state).toBe('AbortError'));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up when the body stalls', async () => {
    const stalling: typeof fetch = async (_, init) =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"a":'));
            untilAborted(init?.signal).catch((error: unknown) => controller.error(error));
          },
        }),
      );
    const seen = watch(limited(stalling)(URL_ASKED));
    await settle();
    vi.advanceTimersByTime(9999);
    await settle();
    expect(seen.state).toBe('waiting');
    vi.advanceTimersByTime(1);
    await vi.waitFor(() => expect(seen.state).toBe('AbortError'));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('hands on an answer in time as it is, and clears its timer', async () => {
    const calls: { input: unknown; init: RequestInit | undefined }[] = [];
    const response = await limited(async (input, init) => {
      calls.push({ input, init });
      return new Response('{"a":1}', { status: 429, headers: { 'content-type': 'application/json' } });
    })(URL_ASKED, { credentials: 'omit' });
    expect(vi.getTimerCount()).toBe(0);
    expect(response.status).toBe(429);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(await response.json()).toEqual({ a: 1 });
    expect(calls).toEqual([{ input: URL_ASKED, init: { credentials: 'omit', signal: expect.any(AbortSignal) } }]);
    expect(calls[0]?.init?.signal?.aborted).toBe(false);
  });

  it('gives up as well when the caller does, before the request or during it', async () => {
    const caller = new AbortController();
    const send = limited((_, init) =>
      init?.signal?.aborted ? Promise.reject(init.signal.reason) : untilAborted(init?.signal),
    );
    const seen = watch(send(URL_ASKED, { signal: caller.signal }));
    await settle();
    expect(seen.state).toBe('waiting');
    caller.abort();
    await vi.waitFor(() => expect(seen.state).toBe('AbortError'));
    await expect(send(URL_ASKED, { signal: caller.signal })).rejects.toThrow(DOMException);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears its timer when the request fails', async () => {
    const failing = limited(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(failing(URL_ASKED)).rejects.toThrow('Failed to fetch');
    expect(vi.getTimerCount()).toBe(0);
  });
});
