import { expect } from '@playwright/test';
import { guarded as test } from './play-support';

test('the hub is served with the security headers', async ({ request }) => {
  const headers = (await request.get('/')).headers();
  expect(headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['permissions-policy']).toContain('camera=()');
  // Games read device motion, so these two must stay allowed.
  expect(headers['permissions-policy']).not.toContain('accelerometer');
  expect(headers['permissions-policy']).not.toContain('gyroscope');
});
