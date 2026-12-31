import { expect, it } from 'vitest';
import { landscapeAngles, landscapeUp } from './test-support';
import { orientationToUp } from './vector';

it('gives device angles that read back as the landscape pose', () => {
  for (const side of [1, -1] as const) {
    for (let tilt = -80; tilt <= 80; tilt += 10) {
      const { beta, gamma } = landscapeAngles(tilt, side);
      const up = orientationToUp(beta, gamma);
      landscapeUp(tilt, side).forEach((value, i) => expect(up?.[i]).toBeCloseTo(value, 5));
      expect(beta).toBeGreaterThanOrEqual(-180);
      expect(beta).toBeLessThanOrEqual(180);
      expect(gamma).toBeGreaterThanOrEqual(-90);
      expect(gamma).toBeLessThan(90);
    }
  }
});
