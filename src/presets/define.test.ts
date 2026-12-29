import { expect, it } from 'vitest';
import { textKey } from '../core/deck/validate';
import { definePreset } from './define';

it('builds a deck with ids that follow from the slug and the card texts', () => {
  expect(definePreset('a-b', 'A B', 'peragain', ['Satu', 'dua  tiga'])).toEqual({
    id: 'preset:a-b',
    name: 'A B',
    style: 'peragain',
    createdAt: 0,
    updatedAt: 0,
    cards: [
      { id: `preset:a-b:${textKey('Satu')}`, text: 'Satu' },
      { id: `preset:a-b:${textKey('dua  tiga')}`, text: 'dua  tiga' },
    ],
  });
});
