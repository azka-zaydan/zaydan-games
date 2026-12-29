import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const INK = '#15161a';
const COBALT = '#2438ff';
const PAPER = '#f4f4f0';

// The tile is dark on purpose. In Dark appearance iOS swaps a light tile for a dark one and keeps
// the rest as drawn, which hides a light letter. A dark tile reads the same in both appearances.

// Same mark as public/favicon.svg, drawn on its 32 unit grid.
const MARK = `<g transform="rotate(-8 16 16)">
  <rect x="4" y="7" width="24" height="18" rx="2.5" fill="${COBALT}"/>
  <path d="M11 11.5H21V13.9L14.8 18.1H21V20.5H11V18.1L17.2 13.9H11Z" fill="${PAPER}"/>
</g>`;

// A 44 unit view box keeps the mark inside the central 60% that maskable icons guarantee.
const ICONS = [
  { file: 'icon-192.png', size: 192, view: 32 },
  { file: 'icon-512.png', size: 512, view: 32 },
  { file: 'maskable-512.png', size: 512, view: 44 },
  { file: 'apple-touch-icon.png', size: 180, view: 32 },
];

const outDir = new URL('../public/icons/', import.meta.url);
await mkdir(outDir, { recursive: true });

for (const { file, size, view } of ICONS) {
  const origin = (32 - view) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${origin} ${origin} ${view} ${view}">
  <rect x="${origin}" y="${origin}" width="${view}" height="${view}" fill="${INK}"/>
  ${MARK}
</svg>`;
  await sharp(Buffer.from(svg))
    .flatten({ background: INK })
    .png()
    .toFile(fileURLToPath(new URL(file, outDir)));
}
