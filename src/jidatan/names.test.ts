import { expect, it } from 'vitest';
import { dayName } from './names';

it('names a day in Indonesian, by the day it is in the time zone', () => {
  expect(dayName(Date.UTC(2026, 11, 30, 12), 'Asia/Jakarta')).toBe('30 Des 2026');
  expect(dayName(Date.UTC(2026, 11, 30, 18), 'Asia/Jakarta')).toBe('31 Des 2026');
});
