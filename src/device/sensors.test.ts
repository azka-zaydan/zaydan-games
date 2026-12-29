// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listenToSensors, requestSensorAccess } from './sensors';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubConstructors(orientation?: () => Promise<string>, motion?: () => Promise<string>) {
  vi.stubGlobal('DeviceOrientationEvent', { requestPermission: orientation });
  vi.stubGlobal('DeviceMotionEvent', { requestPermission: motion });
}

const granted = () => Promise.resolve('granted');

describe('requestSensorAccess', () => {
  it('is unsupported when neither event constructor exists', async () => {
    await expect(requestSensorAccess()).resolves.toBe('unsupported');
  });

  it('is granted when nothing needs asking', async () => {
    stubConstructors();
    await expect(requestSensorAccess()).resolves.toBe('granted');
  });

  it('is granted when both answer granted', async () => {
    stubConstructors(granted, granted);
    await expect(requestSensorAccess()).resolves.toBe('granted');
  });

  it.each(['prompt', 'default', 'anything else'])('is granted when the answer is %s', async (answer) => {
    const undecided = () => Promise.resolve(answer);
    stubConstructors(undecided, undecided);
    await expect(requestSensorAccess()).resolves.toBe('granted');
    stubConstructors(undecided, granted);
    await expect(requestSensorAccess()).resolves.toBe('granted');
  });

  it.each([
    ['answers denied', () => Promise.resolve('denied')],
    ['rejects', () => Promise.reject(new Error('no gesture'))],
    [
      'throws',
      (): Promise<string> => {
        throw new Error('broken');
      },
    ],
  ])('is denied when one %s', async (_, failing) => {
    stubConstructors(failing, granted);
    await expect(requestSensorAccess()).resolves.toBe('denied');
    stubConstructors(granted, failing);
    await expect(requestSensorAccess()).resolves.toBe('denied');
  });

  it('asks for both before it returns, to keep the user gesture', async () => {
    const orientation = vi.fn(granted);
    const motion = vi.fn(granted);
    stubConstructors(orientation, motion);
    const answer = requestSensorAccess();
    expect(orientation).toHaveBeenCalledTimes(1);
    expect(motion).toHaveBeenCalledTimes(1);
    await answer;
  });
});

describe('listenToSensors', () => {
  function listen() {
    const page = new EventTarget();
    vi.stubGlobal('window', page);
    const emit = vi.fn();
    const stop = listenToSensors(emit);
    const send = (type: string, data: object) => page.dispatchEvent(Object.assign(new Event(type), data));
    return { emit, stop, send };
  }

  it('passes on orientation', () => {
    const { emit, send } = listen();
    send('deviceorientation', { beta: 1, gamma: 2 });
    expect(emit).toHaveBeenCalledWith({ kind: 'orientation', beta: 1, gamma: 2 });
  });

  it('passes on motion, with nulls when there is no acceleration', () => {
    const { emit, send } = listen();
    send('devicemotion', { accelerationIncludingGravity: { x: 1, y: 2, z: 3 } });
    expect(emit).toHaveBeenLastCalledWith({ kind: 'motion', x: 1, y: 2, z: 3 });
    send('devicemotion', { accelerationIncludingGravity: null });
    expect(emit).toHaveBeenLastCalledWith({ kind: 'motion', x: null, y: null, z: null });
  });

  it('emits nothing after it is stopped', () => {
    const { emit, stop, send } = listen();
    stop();
    send('deviceorientation', { beta: 1, gamma: 2 });
    send('devicemotion', { accelerationIncludingGravity: null });
    expect(emit).not.toHaveBeenCalled();
  });

  it('does not throw without a window', () => {
    expect(() => listenToSensors(vi.fn())()).not.toThrow();
  });
});
