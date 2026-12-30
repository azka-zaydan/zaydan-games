import { expect, it } from 'vitest';
import { dayName, sizeName } from './names';

it('names a day in Indonesian, by the day it is in the time zone', () => {
  expect(dayName(Date.UTC(2026, 11, 30, 12), 'Asia/Jakarta')).toBe('30 Des 2026');
  expect(dayName(Date.UTC(2026, 11, 30, 18), 'Asia/Jakarta')).toBe('31 Des 2026');
});

it('names a size in KB, and from 1 MB on in MB with a comma', () => {
  const KB = 1024;
  const sizes = [1, 340 * KB, 1023 * KB, 1024 * KB - 1, 1.2 * KB * KB, 128 * KB * KB];
  expect(sizes.map(sizeName)).toEqual(['1 KB', '340 KB', '1023 KB', '1,0 MB', '1,2 MB', '128,0 MB']);
});
