// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWakeLock } from './wake-lock';

const unhandled = vi.fn();

beforeEach(() => {
  unhandled.mockClear();
  process.on('unhandledRejection', unhandled);
});

afterEach(() => {
  process.off('unhandledRejection', unhandled);
  vi.unstubAllGlobals();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function fakeSentinel() {
  return Object.assign(new EventTarget(), { release: vi.fn().mockResolvedValue(undefined) });
}

function stubWakeLock() {
  const answers: { resolve: (sentinel: object) => void; reject: (error: Error) => void }[] = [];
  const request = vi.fn(() => new Promise<object>((resolve, reject) => answers.push({ resolve, reject })));
  vi.stubGlobal('navigator', { wakeLock: { request } });
  return { request, answers };
}

describe('createWakeLock', () => {
  it('asks once while a lock is being asked for or held', async () => {
    const { request, answers } = stubWakeLock();
    const lock = createWakeLock();
    lock.hold();
    lock.hold();
    answers[0]!.resolve(fakeSentinel());
    await settle();
    lock.hold();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('screen');
  });

  it('releases the lock it has, and asks again afterwards', async () => {
    const { request, answers } = stubWakeLock();
    const lock = createWakeLock();
    const sentinel = fakeSentinel();
    lock.hold();
    answers[0]!.resolve(sentinel);
    await settle();
    lock.release();
    lock.release();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
    lock.hold();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('releases at once a lock that arrives after release', async () => {
    const { answers } = stubWakeLock();
    const lock = createWakeLock();
    const sentinel = fakeSentinel();
    lock.hold();
    lock.release();
    answers[0]!.resolve(sentinel);
    await settle();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
  });

  it('keeps a lock that arrives after it was wanted again', async () => {
    const { request, answers } = stubWakeLock();
    const lock = createWakeLock();
    const sentinel = fakeSentinel();
    lock.hold();
    lock.release();
    lock.hold();
    answers[0]!.resolve(sentinel);
    await settle();
    expect(sentinel.release).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('forgets a lock the browser takes away', async () => {
    const { request, answers } = stubWakeLock();
    const lock = createWakeLock();
    const sentinel = fakeSentinel();
    lock.hold();
    answers[0]!.resolve(sentinel);
    await settle();
    sentinel.dispatchEvent(new Event('release'));
    lock.hold();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('forgets a lock that was taken away before it arrived', async () => {
    const { request, answers } = stubWakeLock();
    const lock = createWakeLock();
    lock.hold();
    answers[0]!.resolve(Object.assign(fakeSentinel(), { released: true }));
    await settle();
    lock.hold();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('asks again after a refusal, with no unhandled rejection', async () => {
    const { request, answers } = stubWakeLock();
    const lock = createWakeLock();
    lock.hold();
    answers[0]!.reject(new Error('battery saver'));
    await settle();
    lock.hold();
    expect(request).toHaveBeenCalledTimes(2);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('survives a release that fails', async () => {
    const { answers } = stubWakeLock();
    const lock = createWakeLock();
    const sentinel = fakeSentinel();
    sentinel.release.mockRejectedValue(new Error('gone'));
    lock.hold();
    answers[0]!.resolve(sentinel);
    await settle();
    lock.release();
    await settle();
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('does nothing without the API', async () => {
    vi.stubGlobal('navigator', {});
    const lock = createWakeLock();
    expect(() => {
      lock.hold();
      lock.release();
    }).not.toThrow();
    await settle();
    expect(unhandled).not.toHaveBeenCalled();
  });
});
