import type { SensorAccess } from '../core/play/view';

export type RawSample =
  | { kind: 'orientation'; beta: number | null; gamma: number | null }
  | { kind: 'motion'; x: number | null; y: number | null; z: number | null };

// iOS only, so the DOM typings leave it out.
interface PermissionedEvent {
  requestPermission?: () => Promise<string>;
}

function ask(event: PermissionedEvent | null): Promise<string> {
  try {
    // Called as a method: it needs its constructor as `this`.
    return Promise.resolve(event?.requestPermission ? event.requestPermission() : 'granted');
  } catch {
    return Promise.resolve('denied');
  }
}

// Not `async`: iOS only asks inside a user gesture, so both requests go out before this returns.
export function requestSensorAccess(): Promise<SensorAccess> {
  const orientation =
    typeof DeviceOrientationEvent === 'undefined' ? null : (DeviceOrientationEvent as PermissionedEvent);
  const motion = typeof DeviceMotionEvent === 'undefined' ? null : (DeviceMotionEvent as PermissionedEvent);
  if (orientation === null && motion === null) return Promise.resolve('unsupported');
  return Promise.all([ask(orientation), ask(motion)]).then(
    // Chromium can answer 'prompt'. Only a clear no counts as one; a sensor that stays silent is noticed later.
    (answers) => (answers.includes('denied') ? 'denied' : 'granted'),
    () => 'denied',
  );
}

export function listenToSensors(emit: (sample: RawSample) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const onOrientation = ({ beta, gamma }: DeviceOrientationEvent) => {
    emit({ kind: 'orientation', beta, gamma });
  };
  const onMotion = ({ accelerationIncludingGravity: gravity }: DeviceMotionEvent) => {
    emit({ kind: 'motion', x: gravity?.x ?? null, y: gravity?.y ?? null, z: gravity?.z ?? null });
  };
  window.addEventListener('deviceorientation', onOrientation);
  window.addEventListener('devicemotion', onMotion);
  return () => {
    window.removeEventListener('deviceorientation', onOrientation);
    window.removeEventListener('devicemotion', onMotion);
  };
}
