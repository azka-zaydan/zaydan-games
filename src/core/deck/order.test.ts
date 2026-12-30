import { expect, it } from 'vitest';
import { newDeck } from './edit';
import { newestFirst } from './order';

it('puts the newest made deck first, ties by id', () => {
  const decks = [newDeck('c', 'x', 'jelasin', 1), newDeck('b', 'x', 'jelasin', 2), newDeck('a', 'x', 'jelasin', 1)];
  expect(decks.sort(newestFirst).map((deck) => deck.id)).toEqual(['b', 'a', 'c']);
});
