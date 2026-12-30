import { PHOTO_MAX_PIXELS, PHOTO_MAX_SIDE, fitWithin } from '../core/media/size';

export type PhotoError = 'decode' | 'too-large' | 'encode';
export type Imported =
  | { ok: true; bytes: ArrayBuffer; type: 'image/jpeg'; width: number; height: number }
  | { ok: false; reason: PhotoError };

const TYPE = 'image/jpeg';
const QUALITY = 0.8;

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

/** Resolves null when it cannot be read as a picture. `decode()` is not used: it refuses some large photos that do draw. */
function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.addEventListener('load', () => resolve(image));
    image.addEventListener('error', () => resolve(null));
    image.src = url;
  });
}

function encode(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, TYPE, QUALITY));
}
