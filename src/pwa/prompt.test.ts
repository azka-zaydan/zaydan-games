// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The kept offer lives in the module, so every test loads a fresh one.
let prompts: typeof import('./prompt');

beforeEach(async () => {
  vi.resetModules();
  prompts = await import('./prompt');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubWindow(): EventTarget {
  const target = new EventTarget();
  vi.stubGlobal('window', target);
  return target;
}

function offer(outcome: 'accepted' | 'dismissed' = 'accepted') {
  return Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(() => Promise.resolve()),
    userChoice: Promise.resolve({ outcome }),
  });
}

describe('install prompt', () => {
  it('has nothing to show before the browser offers', async () => {
    stubWindow();
    prompts.watchInstallPrompt();

    expect(prompts.canPromptInstall()).toBe(false);
    expect(await prompts.promptInstall()).toBe('unavailable');
  });

  it('does nothing without a window', async () => {
    expect(() => prompts.watchInstallPrompt()).not.toThrow();
    expect(await prompts.promptInstall()).toBe('unavailable');
  });

  it('keeps the offer, stops the browser banner and shows it once', async () => {
    const target = stubWindow();
    const event = offer();
    prompts.watchInstallPrompt();

    target.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(event.prompt).not.toHaveBeenCalled();
    expect(prompts.canPromptInstall()).toBe(true);
    const shown = prompts.promptInstall();
    expect(event.prompt).toHaveBeenCalledTimes(1); // still inside the tap
    expect(prompts.canPromptInstall()).toBe(false);
    expect(await shown).toBe('accepted');
    expect(await prompts.promptInstall()).toBe('unavailable');
    expect(event.prompt).toHaveBeenCalledTimes(1);
  });

  it('resolves what the person chose', async () => {
    const target = stubWindow();
    prompts.watchInstallPrompt();
    target.dispatchEvent(offer('dismissed'));

    expect(await prompts.promptInstall()).toBe('dismissed');
  });

  it.each([
    [
      'throws',
      () => {
        throw new Error('no');
      },
    ],
    ['rejects', () => Promise.reject(new Error('no'))],
  ])('resolves dismissed when prompt() %s', async (_, prompt) => {
    const target = stubWindow();
    prompts.watchInstallPrompt();
    target.dispatchEvent(Object.assign(offer(), { prompt }));

    expect(await prompts.promptInstall()).toBe('dismissed');
    expect(prompts.canPromptInstall()).toBe(false);
  });

  it('forgets the offer once the app is installed', async () => {
    const target = stubWindow();
    prompts.watchInstallPrompt();
    target.dispatchEvent(offer());

    target.dispatchEvent(new Event('appinstalled'));

    expect(prompts.canPromptInstall()).toBe(false);
    expect(await prompts.promptInstall()).toBe('unavailable');
  });

  it('listens once however often it is called', () => {
    const target = stubWindow();
    const added = vi.spyOn(target, 'addEventListener');

    prompts.watchInstallPrompt();
    prompts.watchInstallPrompt();

    expect(added.mock.calls.map(([type]) => type)).toEqual(['beforeinstallprompt', 'appinstalled']);
  });
});

describe('installOffer', () => {
  it.each([
    [{ standalone: false, canPrompt: true, ios: false }, 'prompt'],
    [{ standalone: false, canPrompt: true, ios: true }, 'prompt'],
    [{ standalone: false, canPrompt: false, ios: true }, 'steps'],
    [{ standalone: false, canPrompt: false, ios: false }, null],
    [{ standalone: true, canPrompt: true, ios: true }, null],
  ] as const)('leads %o to %s', (input, expected) => {
    expect(prompts.installOffer(input)).toBe(expected);
  });
});

describe('onInstallChange', () => {
  function listen() {
    const target = stubWindow();
    const run = vi.fn<() => void>();
    const stop = prompts.onInstallChange(run);
    prompts.watchInstallPrompt();
    return { target, run, stop };
  }

  it('runs when the offer arrives, with the offer already kept', () => {
    const { target, run } = listen();
    run.mockImplementation(() => expect(prompts.canPromptInstall()).toBe(true));

    target.dispatchEvent(offer());

    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs when the offer is used', async () => {
    const { target, run } = listen();
    const event = offer();
    target.dispatchEvent(event);
    run.mockClear();

    const shown = prompts.promptInstall();

    expect(run).toHaveBeenCalledTimes(1);
    expect(event.prompt).toHaveBeenCalledTimes(1); // the listener does not put off the question
    expect(prompts.canPromptInstall()).toBe(false);
    await shown;
  });

  it('runs once the app is installed', () => {
    const { target, run } = listen();

    target.dispatchEvent(new Event('appinstalled'));

    expect(run).toHaveBeenCalledTimes(1);
  });

  it('no longer runs a listener that was stopped', async () => {
    const { target, run, stop } = listen();
    const other = vi.fn();
    prompts.onInstallChange(other);

    stop();
    target.dispatchEvent(offer());
    await prompts.promptInstall();
    target.dispatchEvent(new Event('appinstalled'));

    expect(run).not.toHaveBeenCalled();
    expect(other).toHaveBeenCalledTimes(3);
  });
});

describe('isStandalone', () => {
  const inMode = (mode: string) =>
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === `(display-mode: ${mode})` }));

  it.each(['standalone', 'fullscreen', 'minimal-ui'])('is true in display mode %s', (mode) => {
    vi.stubGlobal('navigator', {});
    inMode(mode);

    expect(prompts.isStandalone()).toBe(true);
  });

  it('is true for an iOS app on the Home Screen', () => {
    vi.stubGlobal('navigator', { standalone: true });
    inMode('browser');

    expect(prompts.isStandalone()).toBe(true);
  });

  it('is false in a browser tab', () => {
    vi.stubGlobal('navigator', { standalone: false });
    inMode('browser');

    expect(prompts.isStandalone()).toBe(false);
  });

  it('is false without matchMedia', () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('matchMedia', undefined);

    expect(prompts.isStandalone()).toBe(false);
  });
});
