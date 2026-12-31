// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canShareLinks, copyText, downloadFile, fileWays, keepPart, makeFile, shareFile, shareLink } from './hand-out';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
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

describe('fileWays', () => {
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
  const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K)';
  const share = () => Promise.resolve();

  it.each([
    ['the installed app on iOS', { userAgent: IPHONE, standalone: true, share }, ['share']],
    ['a browser on iOS', { userAgent: IPHONE, standalone: false, share }, ['share', 'download']],
    ['a browser on iOS without a sheet', { userAgent: IPHONE }, ['download']],
    ['Android', { userAgent: ANDROID, share }, ['download']],
    ['a computer', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', share }, ['download']],
  ])('knows %s', (_, navigator, ways) => {
    vi.stubGlobal('navigator', navigator);
    expect(fileWays()).toEqual(ways);
  });
});

describe('makeFile', () => {
  it('joins the parts, each as it lies in its own memory', async () => {
    const file = makeFile('jidatan-jajan.zip', [Uint8Array.of(9, 1, 2, 9).subarray(1, 3), Uint8Array.of(3)]);
    expect(file).toMatchObject({ name: 'jidatan-jajan.zip', type: 'application/zip', size: 3 });
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(Uint8Array.of(1, 2, 3));
  });
  it('makes no second Blob of a part that is one already', async () => {
    const made = vi.fn();
    vi.stubGlobal(
      'Blob',
      class extends Blob {
        constructor(parts?: BlobPart[]) {
          super(parts);
          made(parts);
        }
      },
    );
    const [head, picture] = [Uint8Array.of(1), Uint8Array.of(2, 3)];
    const file = makeFile('a.zip', [head, keepPart(picture)]);
    expect(made.mock.calls).toEqual([[[picture]], [[head]]]);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(Uint8Array.of(1, 2, 3));
  });
});

describe('shareFile', () => {
  it('hands over the file and nothing else, at once', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share });
    const file = makeFile('a.zip', []);
    const sharing = shareFile(file);
    expect(share.mock.calls).toEqual([[{ files: [file] }]]);
    expect(await sharing).toBe('sent');
  });
  it('tells a closed sheet from a failure', async () => {
    const share = vi.fn().mockRejectedValueOnce(new DOMException('closed', 'AbortError'));
    share.mockRejectedValueOnce(new DOMException('no tap', 'NotAllowedError'));
    vi.stubGlobal('navigator', { share });
    expect(await shareFile(makeFile('a.zip', []))).toBe('cancelled');
    expect(await shareFile(makeFile('a.zip', []))).toBe('failed');
  });
  it('fails where the browser has no sheet', async () => {
    vi.stubGlobal('navigator', {});
    expect(await shareFile(makeFile('a.zip', []))).toBe('failed');
  });
});

describe('downloadFile', () => {
  it('clicks a link to the file under its name, and lets go of the address five minutes later', () => {
    vi.useFakeTimers();
    const link = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
    vi.stubGlobal('document', { createElement: () => link, body: { append: vi.fn() } });
    const create = vi.spyOn(globalThis.URL, 'createObjectURL').mockReturnValue('blob:a');
    const revoke = vi.spyOn(globalThis.URL, 'revokeObjectURL').mockReturnValue();
    const file = makeFile('jidatan-jajan.zip', []);
    downloadFile(file);
    expect(create).toHaveBeenCalledWith(file);
    expect(link).toMatchObject({ href: 'blob:a', download: 'jidatan-jajan.zip' });
    expect(link.click).toHaveBeenCalledOnce();
    expect(link.remove).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(299_999);
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revoke.mock.calls).toEqual([['blob:a']]);
  });
});
