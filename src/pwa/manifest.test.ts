// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { t } from '../i18n';

interface ManifestIcon {
  src: string;
  sizes: string;
}

interface Manifest {
  name: string;
  short_name: string;
  icons: ManifestIcon[];
}

const PUBLIC = new URL('../../public/', import.meta.url);

const manifest: Manifest = JSON.parse(
  await readFile(new URL('manifest.webmanifest', PUBLIC), 'utf8'),
);

/** Every icon a phone can put on its Home Screen: the manifest's, and the one iOS reads from the page. */
const ICONS: ManifestIcon[] = [
  ...manifest.icons,
  { src: '/icons/apple-touch-icon.png', sizes: '180x180' },
];

type Rgb = [number, number, number];

/** WCAG relative luminance of an sRGB colour. */
function luminance([r, g, b]: Rgb): number {
  const [lr, lg, lb] = [r, g, b].map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

async function load(src: string) {
  const file = fileURLToPath(new URL(src.slice(1), PUBLIC));
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number): Rgb => {
    const at = (y * info.width + x) * info.channels;
    return [data[at]!, data[at + 1]!, data[at + 2]!];
  };
  const { isOpaque } = await sharp(file).stats();
  return { width: info.width, height: info.height, isOpaque, pixel };
}

describe('manifest', () => {
  it('gives the app its full name wherever a phone shows one', () => {
    expect(manifest.name).toBe(t('site.appName'));
    expect(manifest.short_name).toBe(t('site.appName'));
  });
});

describe.each(ICONS)('$src', ({ src, sizes }) => {
  it('is the size it is declared as', async () => {
    const { width, height } = await load(src);
    expect(`${width}x${height}`).toBe(sizes);
  });

  it('has no transparency for a phone to fill in', async () => {
    expect((await load(src)).isOpaque).toBe(true);
  });

  // iOS swaps a light tile for a dark one in Dark appearance and keeps the rest as drawn,
  // so anything light on a light tile turns invisible. A dark tile is left as it is.
  it('is one dark tile from edge to edge', async () => {
    const { width, height, pixel } = await load(src);
    const corner = pixel(0, 0);
    expect(luminance(corner)).toBeLessThan(0.05);
    for (let x = 0; x < width; x++) {
      expect(pixel(x, 0), `top ${x}`).toEqual(corner);
      expect(pixel(x, height - 1), `bottom ${x}`).toEqual(corner);
    }
    for (let y = 0; y < height; y++) {
      expect(pixel(0, y), `left ${y}`).toEqual(corner);
      expect(pixel(width - 1, y), `right ${y}`).toEqual(corner);
    }
  });

  it('draws the letter light enough to read on that tile', async () => {
    const { width, height, pixel } = await load(src);
    const letter = pixel(Math.floor(width / 2), Math.floor(height / 2));
    expect(contrast(letter, pixel(0, 0))).toBeGreaterThanOrEqual(7);
  });
});
