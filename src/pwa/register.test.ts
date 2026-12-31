// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let registerServiceWorker: typeof import('./register').registerServiceWorker;

beforeEach(async () => {
  vi.resetModules();
  ({ registerServiceWorker } = await import('./register'));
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

function stubBrowser(registration: Promise<object>, controller: object | null = {}) {
  const container = Object.assign(new EventTarget(), {
    register: vi.fn().mockReturnValue(registration),
    controller,
  });
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const reload = vi.fn();
  vi.stubGlobal('navigator', { serviceWorker: container });
  vi.stubGlobal('document', page);
  vi.stubGlobal('location', { reload });
  return { container, page, reload };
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
    const { container } = stubBrowser(Promise.reject(new Error('blocked')), null);
    registerServiceWorker();
    await settle();
    expect(container.register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
  });

  it('checks for an update when the page loads and when it becomes visible again', async () => {
    const reg = fakeRegistration();
    const { page } = stubBrowser(Promise.resolve(reg));
    registerServiceWorker();
    await settle();
    expect(reg.update).toHaveBeenCalledTimes(1);

    page.visibilityState = 'hidden';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).toHaveBeenCalledTimes(1);

    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).toHaveBeenCalledTimes(2);
  });

  it('hands the page to a waiting worker, and reloads once that is in control', async () => {
    const waiting = { postMessage: vi.fn() };
    const { container, reload } = stubBrowser(Promise.resolve(fakeRegistration({ waiting })));
    registerServiceWorker();
    await settle();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reload).not.toHaveBeenCalled();
    container.dispatchEvent(new Event('controllerchange'));
    container.dispatchEvent(new Event('controllerchange'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload a first visit, which nothing controls yet', async () => {
    const waiting = { postMessage: vi.fn() };
    const { container, reload } = stubBrowser(Promise.resolve(fakeRegistration({ waiting })), null);
    registerServiceWorker();
    await settle();
    container.dispatchEvent(new Event('controllerchange'));
    expect(reload).not.toHaveBeenCalled();
  });
});
