// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReloadNote } from './update';

let update: typeof import('./update');

beforeEach(async () => {
  vi.resetModules();
  update = await import('./update');
});

const TAKE_OVER = { type: 'SKIP_WAITING' };

function fakeWorker(state = 'installed') {
  return Object.assign(new EventTarget(), { state, postMessage: vi.fn() });
}

type FakeWorker = ReturnType<typeof fakeWorker>;

function fakeRegistration(workers: { waiting?: FakeWorker; installing?: FakeWorker } = {}) {
  return Object.assign(new EventTarget(), {
    waiting: workers.waiting ?? null,
    installing: workers.installing ?? null,
    update: vi.fn().mockResolvedValue(undefined),
  });
}

type FakeRegistration = ReturnType<typeof fakeRegistration>;

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A page whose worker and visibility the test moves by hand. */
async function open(
  reg: unknown,
  {
    controlled = true,
    build = 'a',
    worker = new Promise<string>(() => {}), // one of before this question existed never answers it
    last = null as ReloadNote | null,
    keeps = true, // the storage of the tab works
  } = {},
) {
  const reload = vi.fn();
  const freeze = vi.fn();
  const stop = vi.fn();
  const thaw = vi.fn();
  const clock = { now: 1_000_000 };
  const timer = { ms: 0, run: () => {}, stopped: 0 };
  let restore = () => {};
  let note = last;
  let control = () => {};
  let show = () => {};
  let readdress = () => {};
  update.watchUpdates(Promise.resolve(reg) as Promise<ServiceWorkerRegistration>, {
    controlled,
    onControl: (run) => (control = run),
    onVisible: (run) => (show = run),
    onAddress: (run) => (readdress = run),
    reload,
    freeze,
    stop,
    thaw,
    onRestored: (run) => (restore = run),
    build,
    workerBuild: () => worker,
    now: () => clock.now,
    after: (ms, run) => {
      Object.assign(timer, { ms, run });
      return () => {
        timer.stopped += 1;
      };
    },
    lastReload: () => note,
    noteReload: (next) => {
      if (keeps) note = next;
      return keeps;
    },
  });
  await settle();
  return {
    reload,
    freeze,
    stop,
    thaw,
    clock,
    timer,
    note: () => note,
    control: () => control(),
    show: () => show(),
    readdress: () => readdress(),
    restore: () => restore(),
  };
}

/** A new worker is found and gets as far as waiting. */
function install(reg: FakeRegistration): FakeWorker {
  const worker = fakeWorker('installing');
  reg.installing = worker;
  reg.dispatchEvent(new Event('updatefound'));
  expect(worker.postMessage).not.toHaveBeenCalled();
  worker.state = 'installed';
  reg.installing = null;
  reg.waiting = worker;
  worker.dispatchEvent(new Event('statechange'));
  return worker;
}

/** A timer the test runs out by hand. */
function fakeAfter() {
  const timer = { ms: 0, run: () => {}, stop: vi.fn() };
  const after = (ms: number, run: () => void) => {
    Object.assign(timer, { ms, run });
    return timer.stop;
  };
  return { timer, after };
}

describe('a new worker', () => {
  it('takes over when it was waiting as the page loaded, and the page reloads once it has', async () => {
    const waiting = fakeWorker();
    const page = await open(fakeRegistration({ waiting }));
    expect(waiting.postMessage).toHaveBeenCalledWith(TAKE_OVER);
    expect(page.reload).not.toHaveBeenCalled();
    expect(update.isReloading()).toBe(false);
    page.control();
    expect(page.reload).toHaveBeenCalledTimes(1);
    expect(update.isReloading()).toBe(true);
  });

  it('takes over at once when it is found while the page is at rest', async () => {
    const reg = fakeRegistration();
    const page = await open(reg);
    expect(install(reg).postMessage).toHaveBeenCalledWith(TAKE_OVER);
    page.control();
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('takes over when it was already installing as the page loaded', async () => {
    const installing = fakeWorker('installing');
    const reg = fakeRegistration({ installing });
    await open(reg);
    installing.state = 'installed';
    reg.waiting = installing;
    installing.dispatchEvent(new Event('statechange'));
    expect(installing.postMessage).toHaveBeenCalledWith(TAKE_OVER);
  });

  it('waits while the page is busy, and takes over the moment it is not', async () => {
    const reg = fakeRegistration();
    const page = await open(reg);
    update.setBusy(true);
    const worker = install(reg);
    page.show();
    expect(worker.postMessage).not.toHaveBeenCalled();
    update.setBusy(false);
    expect(worker.postMessage).toHaveBeenCalledWith(TAKE_OVER);
    page.control();
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('is waited for by a page that became busy before the registration was known', async () => {
    update.setBusy(true);
    const waiting = fakeWorker();
    await open(fakeRegistration({ waiting }));
    expect(waiting.postMessage).not.toHaveBeenCalled();
    update.setBusy(false);
    expect(waiting.postMessage).toHaveBeenCalledWith(TAKE_OVER);
  });

  it('takes over when the page comes back to the front with one waiting', async () => {
    const reg = fakeRegistration();
    const page = await open(reg);
    const waiting = fakeWorker(); // arrived while the page was frozen, so it heard nothing of it
    reg.waiting = waiting;
    page.show();
    expect(waiting.postMessage).toHaveBeenCalledWith(TAKE_OVER);
  });
});

describe('the reload', () => {
  it('does not happen when a first visit gets its first worker', async () => {
    const waiting = fakeWorker();
    const reg = fakeRegistration({ waiting });
    const page = await open(reg, { controlled: false });
    expect(waiting.postMessage).not.toHaveBeenCalled();
    reg.waiting = null;
    page.control();
    update.setBusy(true);
    update.setBusy(false);
    page.show();
    expect(page.reload).not.toHaveBeenCalled();
  });

  it('does happen for a version that comes later in that visit', async () => {
    const reg = fakeRegistration();
    const page = await open(reg, { controlled: false });
    page.control();
    expect(install(reg).postMessage).toHaveBeenCalledWith(TAKE_OVER);
    page.control();
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('happens once, however often the worker changes', async () => {
    const page = await open(fakeRegistration({ waiting: fakeWorker() }));
    page.control();
    page.control();
    page.show();
    update.setBusy(true);
    update.setBusy(false);
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('waits for the end of what the page is busy with when another tab took the update', async () => {
    const page = await open(fakeRegistration());
    update.setBusy(true);
    page.control();
    page.show();
    expect(page.reload).not.toHaveBeenCalled();
    update.setBusy(false);
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('waits when the page became busy after the worker was told to take over', async () => {
    const page = await open(fakeRegistration({ waiting: fakeWorker() }));
    update.setBusy(true);
    page.control();
    expect(page.reload).not.toHaveBeenCalled();
    update.setBusy(false);
    expect(page.reload).toHaveBeenCalledTimes(1);
  });
});

describe('the page that is about to go', () => {
  it('takes no input any more from before the reload is asked for', async () => {
    const page = await open(fakeRegistration({ waiting: fakeWorker() }));
    expect(page.freeze).not.toHaveBeenCalled();
    page.control();
    expect(page.freeze).toHaveBeenCalledTimes(1);
    expect(page.freeze.mock.invocationCallOrder[0]).toBeLessThan(page.reload.mock.invocationCallOrder[0] ?? 0);
  });
});

describe('a reload that does not happen', () => {
  type Opened = Awaited<ReturnType<typeof open>>;

  it.each([
    [
      'after 10 seconds',
      (page: Opened) => {
        expect(page.timer.ms).toBe(10_000);
        page.timer.run();
      },
    ],
    ['when the page is brought back as it was left', (page: Opened) => page.restore()],
  ])('gives the page back %s, with the navigation stopped first', async (_, recover) => {
    const page = await open(fakeRegistration());
    const back = vi.fn();
    update.onRecover(back);
    page.control();
    expect(page.thaw).not.toHaveBeenCalled();
    recover(page);
    expect(page.stop).toHaveBeenCalledTimes(1);
    expect(page.thaw).toHaveBeenCalledTimes(1);
    expect(page.stop.mock.invocationCallOrder[0]).toBeLessThan(page.thaw.mock.invocationCallOrder[0] ?? 0);
    expect(update.isReloading()).toBe(false);
    expect(back).toHaveBeenCalledTimes(1);
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('gives it back once, and leaves a page alone that was not going anywhere', async () => {
    const page = await open(fakeRegistration());
    page.restore();
    expect(page.stop).not.toHaveBeenCalled();
    page.control();
    page.restore();
    page.timer.run();
    expect(page.stop).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])('is not tried again within the minute (storage works: %s)', async (keeps) => {
    const page = await open(fakeRegistration(), { keeps });
    page.control();
    page.timer.run();
    page.clock.now += 59_000;
    page.show();
    update.setBusy(true);
    update.setBusy(false);
    expect(page.reload).toHaveBeenCalledTimes(1);
    page.clock.now += 1000;
    page.show();
    expect(page.reload).toHaveBeenCalledTimes(2);
  });

  it('counts the 5 seconds from the latest call, when a link made it start over', async () => {
    const page = await open(fakeRegistration());
    page.control();
    page.readdress();
    expect(page.timer.stopped).toBe(1);
    page.timer.run();
    expect(page.thaw).toHaveBeenCalledTimes(1);
  });
});

describe('a link that comes to the open page', () => {
  it('is taken along by a reload that is under way, which goes to the address as it was', async () => {
    const page = await open(fakeRegistration());
    page.readdress();
    expect(page.reload).not.toHaveBeenCalled();
    page.control();
    page.readdress();
    expect(page.reload).toHaveBeenCalledTimes(2);
    expect(page.freeze).toHaveBeenCalledTimes(1);
  });
});

describe('a second update within a minute of the last reload', () => {
  const NOW = 1_000_000;

  it('is left alone at 59 seconds, and taken once the minute is over', async () => {
    const waiting = fakeWorker();
    const page = await open(fakeRegistration({ waiting }), { last: { at: NOW - 59_000, build: null } });
    page.show();
    expect(waiting.postMessage).not.toHaveBeenCalled();
    page.control(); // another tab took it
    expect(page.reload).not.toHaveBeenCalled();
    expect(page.timer.ms).toBe(1000);
    page.clock.now += 1000;
    page.timer.run();
    expect(page.reload).toHaveBeenCalledTimes(1);
    expect(page.note()).toEqual({ at: NOW + 1000, build: null });
  });

  it('is taken at 60 seconds', async () => {
    const waiting = fakeWorker();
    const page = await open(fakeRegistration({ waiting }), { last: { at: NOW - 60_000, build: null } });
    expect(waiting.postMessage).toHaveBeenCalledWith(TAKE_OVER);
    page.control();
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('still waits for a busy page after the minute', async () => {
    const page = await open(fakeRegistration(), { last: { at: NOW - 59_000, build: null } });
    page.control();
    update.setBusy(true);
    page.clock.now += 1000;
    page.timer.run();
    expect(page.reload).not.toHaveBeenCalled();
    update.setBusy(false);
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it('does not wait on a clock that was set back', async () => {
    const page = await open(fakeRegistration(), { last: { at: NOW + 5_000, build: null } });
    page.control();
    expect(page.reload).toHaveBeenCalledTimes(1);
  });
});

describe('a page whose build is not that of its worker', () => {
  it('reloads once it is at rest', async () => {
    update.setBusy(true);
    const page = await open(fakeRegistration(), { worker: Promise.resolve('b') });
    expect(page.reload).not.toHaveBeenCalled();
    update.setBusy(false);
    expect(page.reload).toHaveBeenCalledTimes(1);
    expect(page.note()).toMatchObject({ build: 'b' });
  });

  it('does not reload a second time for the same worker', async () => {
    const page = await open(fakeRegistration(), { worker: Promise.resolve('b'), last: { at: 0, build: 'b' } });
    expect(page.reload).not.toHaveBeenCalled();
  });

  it('does not reload when that could not be noted', async () => {
    const page = await open(fakeRegistration(), { worker: Promise.resolve('b'), keeps: false });
    expect(page.reload).not.toHaveBeenCalled();
    expect(page.freeze).not.toHaveBeenCalled();
    page.control(); // which an update does not need
    expect(page.reload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the same build', { worker: Promise.resolve('a') }],
    ['a first visit', { worker: Promise.resolve('b'), controlled: false }],
    ['a worker that never answers', {}],
  ])('stays for %s', async (_, options) => {
    const page = await open(fakeRegistration(), options);
    expect(page.reload).not.toHaveBeenCalled();
  });
});

describe('looking for an update', () => {
  it('happens when the page loads and each time it comes back to the front', async () => {
    const reg = fakeRegistration();
    const page = await open(reg);
    expect(reg.update).toHaveBeenCalledTimes(1);
    page.show();
    expect(reg.update).toHaveBeenCalledTimes(2);
  });

  it('leaves a first visit alone, whose worker is the newest there is', async () => {
    const reg = fakeRegistration();
    await open(reg, { controlled: false });
    expect(reg.update).not.toHaveBeenCalled();
  });

  it('survives being offline and a registration that fails', async () => {
    const reg = fakeRegistration();
    reg.update.mockRejectedValue(new TypeError('offline'));
    await open(reg);
    await open(Promise.reject(new Error('blocked')));
  });
});

describe('askForVersion', () => {
  it('looks for an update at once, and says after 10 seconds that none came', async () => {
    const reg = fakeRegistration();
    await open(reg);
    const { timer, after } = fakeAfter();
    const none = vi.fn();
    const stop = update.askForVersion(after, none);
    expect(reg.update).toHaveBeenCalledTimes(2);
    expect(timer.ms).toBe(10_000);
    expect(none).not.toHaveBeenCalled();
    timer.run();
    expect(none).toHaveBeenCalledTimes(1);
    stop();
    expect(timer.stop).toHaveBeenCalled();
  });

  it('says nothing when the version is there and about to take over', async () => {
    const reg = fakeRegistration();
    await open(reg);
    const { timer, after } = fakeAfter();
    const none = vi.fn();
    update.askForVersion(after, none);
    install(reg);
    timer.run();
    expect(none).not.toHaveBeenCalled();
  });

  it('says so when the version is there but the page is too busy for it', async () => {
    const reg = fakeRegistration();
    await open(reg);
    const { timer, after } = fakeAfter();
    const none = vi.fn();
    update.askForVersion(after, none);
    update.setBusy(true);
    install(reg);
    timer.run();
    expect(none).toHaveBeenCalledTimes(1);
  });

  it('says nothing while the version is held back by the minute between two reloads', async () => {
    const reg = fakeRegistration();
    const page = await open(reg, { last: { at: 1_000_000 - 30_000, build: null } });
    const { timer, after } = fakeAfter();
    const none = vi.fn();
    update.askForVersion(after, none);
    const worker = install(reg);
    expect(worker.postMessage).not.toHaveBeenCalled();
    timer.run();
    expect(none).not.toHaveBeenCalled();
    page.clock.now += 30_000;
    page.timer.run();
    expect(worker.postMessage).toHaveBeenCalledWith(TAKE_OVER);
  });

  it('goes on waiting for a version whose reload did not happen, and sees to the next try', async () => {
    const page = await open(fakeRegistration());
    const { timer, after } = fakeAfter();
    const none = vi.fn();
    update.askForVersion(after, none);
    page.control();
    timer.run(); // the page is still about to go
    page.timer.run();
    timer.run();
    expect(none).not.toHaveBeenCalled();
    expect(page.timer.ms).toBe(60_000);
    page.clock.now += 60_000;
    page.timer.run();
    expect(page.reload).toHaveBeenCalledTimes(2);
  });

  it('gives its answer also where there is no worker', () => {
    const { timer, after } = fakeAfter();
    const none = vi.fn();
    update.askForVersion(after, none);
    timer.run();
    expect(none).toHaveBeenCalledTimes(1);
  });
});
