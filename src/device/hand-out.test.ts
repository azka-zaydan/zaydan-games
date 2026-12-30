// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canShareLinks, copyText, shareLink } from './hand-out';

afterEach(() => {
  vi.unstubAllGlobals();
});

const URL = 'https://x.test/jidatan/#d=1AbC0';

describe('shareLink', () => {
  it('hands over the link and nothing else, at once', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share });
    expect(canShareLinks()).toBe(true);
    const sharing = shareLink(URL);
    expect(share.mock.calls).toEqual([[{ url: URL }]]);
    expect(await sharing).toBe('sent');
  });
  it('tells a closed sheet from a failure', async () => {
    const share = vi.fn().mockRejectedValueOnce(new DOMException('closed', 'AbortError'));
    share.mockRejectedValueOnce(new DOMException('no tap', 'NotAllowedError'));
    vi.stubGlobal('navigator', { share });
    expect(await shareLink(URL)).toBe('cancelled');
    expect(await shareLink(URL)).toBe('failed');
  });
  it('fails where the browser has no sheet', async () => {
    vi.stubGlobal('navigator', {});
    expect(canShareLinks()).toBe(false);
    expect(await shareLink(URL)).toBe('failed');
  });
});

describe('copyText', () => {
  it('writes to the clipboard at once', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const copying = copyText(URL);
    expect(writeText).toHaveBeenCalledWith(URL);
    expect(await copying).toBe(true);
  });
  it('answers false when the browser refuses or has no clipboard', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('refused')) } });
    expect(await copyText(URL)).toBe(false);
    vi.stubGlobal('navigator', {});
    expect(await copyText(URL)).toBe(false);
  });
});
