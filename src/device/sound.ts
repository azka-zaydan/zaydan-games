import type { Cue } from '../core/session/machine';

export type SoundName = Cue | 'kartu'; // 'kartu': a card has just come up

export interface Note {
  freq: number; // hertz
  at: number; // seconds after the sound starts
  length: number; // seconds
  volume: number; // gain
}

export const NOTES: Record<SoundName, readonly Note[]> = {
  tick: [{ freq: 740, at: 0, length: 0.06, volume: 0.25 }],
  kartu: [{ freq: 1320, at: 0, length: 0.18, volume: 0.3 }],
  benar: [
    { freq: 660, at: 0, length: 0.09, volume: 0.3 },
    { freq: 990, at: 0.09, length: 0.16, volume: 0.3 },
  ],
  lewat: [{ freq: 220, at: 0, length: 0.22, volume: 0.3 }],
  'waktu-abis': [
    { freq: 440, at: 0, length: 0.14, volume: 0.3 },
    { freq: 330, at: 0.14, length: 0.14, volume: 0.3 },
    { freq: 247, at: 0.28, length: 0.26, volume: 0.3 },
  ],
};

export interface Sound {
  unlock(): void;
  play(name: SoundName): void;
}

// An exponential ramp cannot start or end at zero.
const SILENT = 0.0001;
const ATTACK_S = 0.012;
const TAIL_S = 0.03;

// Safari only: without it the ringer switch of an iPhone mutes the page.
interface AudioSessionNavigator {
  audioSession?: { type: string };
}

// Older Safari has only the prefixed constructor.
interface WebkitAudioGlobal {
  webkitAudioContext?: typeof AudioContext;
}

function attempt(action: () => void): void {
  try {
    action();
  } catch {
    // The game goes on without sound.
  }
}

function newContext(): AudioContext | null {
  const Context =
    typeof AudioContext === 'undefined' ? (globalThis as WebkitAudioGlobal).webkitAudioContext : AudioContext;
  return Context ? new Context() : null;
}

function resume(context: AudioContext): void {
  context.resume().catch(() => {});
}

function playNote(context: AudioContext, note: Note): void {
  const start = context.currentTime + note.at;
  const end = start + note.length;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.value = note.freq;
  gain.gain.setValueAtTime(SILENT, start);
  gain.gain.exponentialRampToValueAtTime(note.volume, start + ATTACK_S);
  gain.gain.exponentialRampToValueAtTime(SILENT, end);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(start);
  oscillator.stop(end + TAIL_S);
}

export function createSound(): Sound {
  let context: AudioContext | null = null;

  return {
    unlock() {
      attempt(() => {
        if (typeof navigator === 'undefined') return;
        const { audioSession } = navigator as AudioSessionNavigator;
        if (audioSession) audioSession.type = 'playback';
      });
      attempt(() => {
        context ??= newContext();
        if (!context) return;
        resume(context);
        // iOS counts a context as started only once a tap has made it play something.
        const source = context.createBufferSource();
        source.buffer = context.createBuffer(1, 1, context.sampleRate);
        source.connect(context.destination);
        source.start();
      });
    },
    play(name) {
      attempt(() => {
        if (!context) return;
        if (context.state !== 'running') resume(context);
        for (const note of NOTES[name]) playNote(context, note);
      });
    },
  };
}
