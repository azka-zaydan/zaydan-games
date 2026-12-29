import { expect, it } from 'vitest';
import { GAMES, gamePath } from './games';
import { id } from '../i18n/id';

it('every game points at real dictionary entries and a trailing-slash path', () => {
  expect(GAMES.length).toBeGreaterThan(0);
  for (const g of GAMES) {
    expect(id[g.titleKey]).toBeTruthy();
    expect(id[g.blurbKey]).toBeTruthy();
    expect(gamePath(g)).toBe(`/${g.slug}/`);
  }
});
it('slugs are unique', () => {
  expect(new Set(GAMES.map((g) => g.slug)).size).toBe(GAMES.length);
});
