import { PHOTO_MAX_PIXELS, PHOTO_MAX_SIDE, fitWithin } from '../core/media/size';

export type PhotoError = 'decode' | 'too-large' | 'encode';
export type Imported =
  | { ok: true; bytes: ArrayBuffer; type: 'image/jpeg'; width: number; height: number }
  | { ok: false; reason: PhotoError };

const TYPE = 'image/jpeg';
const QUALITY = 0.8;
const LOAD_MS = 30_000; // the editor cannot be left while a picture loads, so one that hangs has to end

/** Decodes a picked or downloaded picture, scales it to PHOTO_MAX_SIDE and encodes it as JPEG. Never throws. */
export async function importPhoto(file: Blob): Promise<Imported> {
  let url: string | null = null;
  let canvas: HTMLCanvasElement | null = null;
  try {
    url = URL.createObjectURL(file);
    const image = await loadImage(url);
    const { naturalWidth, naturalHeight } = image ?? { naturalWidth: 0, naturalHeight: 0 };
    if (!image || naturalWidth === 0 || naturalHeight === 0) return { ok: false, reason: 'decode' };
    if (naturalWidth * naturalHeight > PHOTO_MAX_PIXELS) return { ok: false, reason: 'too-large' };

    const { width, height } = fitWithin(naturalWidth, naturalHeight, PHOTO_MAX_SIDE);
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return { ok: false, reason: 'encode' };
    // JPEG has no transparency, and would turn it black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);

    const blob = await encode(canvas);
    // A browser that cannot write a type gives a PNG instead.
    if (blob?.type !== TYPE) return { ok: false, reason: 'encode' };
    return { ok: true, bytes: await blob.arrayBuffer(), type: TYPE, width, height };
  } catch {
    return { ok: false, reason: 'encode' };
  } finally {
    if (url !== null) URL.revokeObjectURL(url);
    // iOS holds on to the memory of a canvas for a while, unless it has no size.
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

/** The size of a picture as the browser decodes it; null when it does not decode, has more than PHOTO_MAX_PIXELS, or a side above PHOTO_MAX_SIDE. Never throws. */
export async function measurePhoto(
  bytes: Uint8Array,
  type: 'image/jpeg',
): Promise<{ width: number; height: number } | null> {
  let url: string | null = null;
  try {
    url = URL.createObjectURL(new Blob([bytes.slice()], { type })); // a Blob takes no view of shared memory
    const image = await loadImage(url);
    if (!image) return null;
    const { naturalWidth: width, naturalHeight: height } = image;
    if (width === 0 || height === 0 || width * height > PHOTO_MAX_PIXELS) return null;
    return Math.max(width, height) > PHOTO_MAX_SIDE ? null : { width, height };
  } catch {
    return null;
  } finally {
    if (url !== null) URL.revokeObjectURL(url);
  }
}

/** Resolves null when it cannot be read as a picture, or not within LOAD_MS. `decode()` is not used: it refuses some large photos that do draw. */
function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    const end = (loaded: HTMLImageElement | null) => {
      clearTimeout(giveUp);
      resolve(loaded);
    };
    const giveUp = setTimeout(() => end(null), LOAD_MS);
    image.addEventListener('load', () => end(image));
    image.addEventListener('error', () => end(null));
    image.src = url;
  });
}

function encode(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, TYPE, QUALITY));
}
