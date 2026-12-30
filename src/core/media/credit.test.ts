import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../test-support';
import { creditParts } from './credit';

const credit = deepFreeze({
  title: 'Rendang',
  author: 'Ani',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  source: 'https://commons.wikimedia.org/wiki/File:Rendang.jpg',
});

describe('creditParts', () => {
  it('gives the line with the author', () => {
    expect(creditParts(credit)).toStrictEqual({
      key: 'credit.line',
      params: { title: 'Rendang', author: 'Ani', license: 'CC BY-SA 4.0' },
    });
  });
  it('picks the line without an author when there is none', () => {
    expect(creditParts({ ...credit, author: '' })).toStrictEqual({
      key: 'credit.line.noAuthor',
      params: { title: 'Rendang', author: '', license: 'CC BY-SA 4.0' },
    });
  });
});
