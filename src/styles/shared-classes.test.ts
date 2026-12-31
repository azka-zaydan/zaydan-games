import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SRC = new URL('../', import.meta.url);
const markup = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((path) => /\.(svelte|astro)$/.test(path));

// Names that held a component's own copy of what `global.css` has as a utility.
const OWN_COPY = /\bconst (?:BUTTON|MAIN_BUTTON|MAIN|QUIET|FIELD|NOTE|LINE|BAR|CLEAR_OF_BAR)\b/;
// What only those utilities are made of, for a copy that is written straight into the markup.
const WRITTEN_OUT = /sticky bottom-0|scroll-mb-40|border-ink bg-card px-3|border-ink px-[34]|bg-cobalt px-/;

describe('the shared utilities', () => {
  it('reads the components', () => {
    expect(markup.length).toBeGreaterThan(20);
  });

  it.each(markup)('%s has no button, field, note or bar styles of its own', (path) => {
    const source = readFileSync(new URL(path, SRC), 'utf8');
    expect(source).not.toMatch(OWN_COPY);
    expect(source).not.toMatch(WRITTEN_OUT);
  });
});
