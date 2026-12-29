// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let registerServiceWorker: typeof import('./register').registerServiceWorker;
let onUpdateReady: typeof import('./register').onUpdateReady;
let applyUpdate: typeof import('./register').applyUpdate;

beforeEach(async () => {
  vi.resetModules();
  ({ registerServiceWorker, onUpdateReady, applyUpdate } = await import('./register'));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function fakeRegistration(overrides: { waiting?: object | null; installing?: object | null } = {}) {
  return Object.assign(new EventTarget(), {
    waiting: null as object | null,
    installing: null as object | null,
    update: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });
}

function stubServiceWorker(registration: object, controller: object | null = {}) {
  const container = Object.assign(new EventTarget(), {
    register: vi.fn().mockResolvedValue(registration),
    controller,
  });
  vi.stubGlobal('navigator', { serviceWorker: container });
  return container;
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('registerServiceWorker', () => {
  it('does nothing and does not throw when service workers are unavailable', () => {
    vi.stubGlobal('navigator', {});
    expect(() => registerServiceWorker()).not.toThrow();
  });

  it('does not throw when registration is rejected', async () => {
    const register = vi.fn().mockRejectedValue(new Error('blocked'));
    vi.stubGlobal('navigator', {
      serviceWorker: { register, addEventListener() {}, controller: null },
    });
    registerServiceWorker();
    await Promise.resolve();
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
  });

  it('checks for an update when the page becomes visible again', async () => {
    const reg = fakeRegistration();
    const page = Object.assign(new EventTarget(), { visibilityState: 'hidden' });
    vi.stubGlobal('document', page);
    stubServiceWorker(reg);
    registerServiceWorker();
    await settle();

    page.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).not.toHaveBeenCalled();

    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).toHaveBeenCalledTimes(1);
  });
});

describe('onUpdateReady', () => {
  it('notifies a listener when a new worker is waiting behind an active one', async () => {
    stubServiceWorker(fakeRegistration({ waiting: {} }));
    const heard = vi.fn();
    onUpdateReady(heard);
    registerServiceWorker();
    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
  });

  it('fires immediately for a listener that subscribes after the update arrived', async () => {
    stubServiceWorker(fakeRegistration({ waiting: {} }));
    registerServiceWorker();
    await settle();
    const heard = vi.fn();
    onUpdateReady(heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('stays quiet on a first install, when nothing controls the page yet', async () => {
    stubServiceWorker(fakeRegistration({ waiting: {} }), null);
    const heard = vi.fn();
    onUpdateReady(heard);
    registerServiceWorker();
    await settle();
    expect(heard).not.toHaveBeenCalled();
  });

  it('notifies once a worker found later finishes installing', async () => {
    const reg = fakeRegistration();
    stubServiceWorker(reg);
    const heard = vi.fn();
    onUpdateReady(heard);
    registerServiceWorker();
    await settle();

    const worker = Object.assign(new EventTarget(), { state: 'installing' });
    reg.installing = worker;
    reg.dispatchEvent(new Event('updatefound'));
    expect(heard).not.toHaveBeenCalled();

    worker.state = 'installed';
    reg.installing = null;
    reg.waiting = worker;
    worker.dispatchEvent(new Event('statechange'));
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('follows a worker that was already installing when registration resolved', async () => {
    const worker = Object.assign(new EventTarget(), { state: 'installing' });
    const reg = fakeRegistration({ installing: worker });
    stubServiceWorker(reg);
    const heard = vi.fn();
    onUpdateReady(heard);
    registerServiceWorker();
    await settle();

    worker.state = 'installed';
    reg.waiting = worker;
    worker.dispatchEvent(new Event('statechange'));
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('stops notifying after unsubscribe', async () => {
    stubServiceWorker(fakeRegistration({ waiting: {} }));
    const heard = vi.fn();
    onUpdateReady(heard)();
    registerServiceWorker();
    await settle();
    expect(heard).not.toHaveBeenCalled();
  });
});

describe('applyUpdate', () => {
  it('tells the waiting worker to take over, then reloads once', async () => {
    const waiting = { postMessage: vi.fn() };
    const container = stubServiceWorker(fakeRegistration({ waiting }));
    const reload = vi.fn();
    vi.stubGlobal('window', { location: { reload } });
    registerServiceWorker();
    await settle();

    applyUpdate();
    applyUpdate();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reload).not.toHaveBeenCalled();

    container.dispatchEvent(new Event('controllerchange'));
    container.dispatchEvent(new Event('controllerchange'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads straight away when another tab already activated the new worker', async () => {
    const reg = fakeRegistration({ waiting: {} });
    stubServiceWorker(reg);
    const reload = vi.fn();
    vi.stubGlobal('window', { location: { reload } });
    registerServiceWorker();
    await settle();

    reg.waiting = null;
    applyUpdate();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does nothing before anything is registered', () => {
    expect(() => applyUpdate()).not.toThrow();
  });
});
