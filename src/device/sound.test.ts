// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSound, NOTES } from './sound';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubAudio(options: { oscillatorFails?: boolean } = {}) {
  const frequencies: number[] = [];
  const contexts: object[] = [];
  const param = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
  class FakeAudioContext {
    state = 'suspended';
    currentTime = 0;
    sampleRate = 44100;
    destination = {};
    constructor() {
      contexts.push(this);
    }
    resume = () => Promise.resolve();
    createBuffer = () => ({});
    createBufferSource = () => ({ buffer: null, connect: vi.fn(), start: vi.fn() });
    createGain = () => ({ gain: param(), connect: vi.fn() });
    createOscillator = () => {
      if (options.oscillatorFails) throw new Error('no oscillator');
      const frequency = param();
      return {
        type: 'sine',
        frequency,
        connect: vi.fn(),
        start: () => frequencies.push(frequency.value),
        stop: vi.fn(),
      };
    };
  }
  vi.stubGlobal('AudioContext', FakeAudioContext);
  return { frequencies, contexts };
}

describe('NOTES', () => {
  const all = Object.values(NOTES).flat();

  it('stays in a comfortable range', () => {
    for (const note of all) {
      expect(note.freq).toBeGreaterThanOrEqual(100);
      expect(note.freq).toBeLessThanOrEqual(2000);
      expect(note.length).toBeLessThanOrEqual(0.3);
      expect(note.volume).toBeLessThanOrEqual(0.3);
      expect(note.at + note.length).toBeLessThanOrEqual(0.8);
    }
  });

  it('rises on benar, stays low on lewat and falls on waktu-abis', () => {
    const [first, second, ...rest] = NOTES.benar;
    expect(rest).toEqual([]);
    expect(second!.freq).toBeGreaterThan(first!.freq);
    expect(second!.at).toBe(first!.at + first!.length);

    expect(NOTES.lewat).toHaveLength(1);
    for (const note of NOTES.benar) expect(NOTES.lewat[0]!.freq).toBeLessThan(note.freq);

    const falling = NOTES['waktu-abis'].map((note) => note.freq);
    expect(falling).toEqual([...new Set(falling)].sort((a, b) => b - a));
  });
});

describe('createSound', () => {
  it('does not throw when played before unlock, or without any AudioContext', () => {
    const sound = createSound();
    expect(() => sound.play('benar')).not.toThrow();
    expect(() => sound.unlock()).not.toThrow();
    expect(() => sound.play('benar')).not.toThrow();
  });

  it('plays the notes of a sound once unlocked, on one context', () => {
    const { frequencies, contexts } = stubAudio();
    const sound = createSound();
    sound.unlock();
    sound.unlock();
    sound.play('benar');
    expect(frequencies).toEqual([660, 990]);
    expect(contexts).toHaveLength(1);
  });

  it('asks for playback audio where the browser has audio sessions', () => {
    const audioSession = { type: 'auto' };
    vi.stubGlobal('navigator', { audioSession });
    createSound().unlock();
    expect(audioSession.type).toBe('playback');
  });

  it('does not throw when an oscillator cannot be made', () => {
    stubAudio({ oscillatorFails: true });
    const sound = createSound();
    sound.unlock();
    expect(() => sound.play('benar')).not.toThrow();
  });
});
