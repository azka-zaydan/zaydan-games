import type { Attachment } from 'svelte/attachments';
import { largestFit } from '../core/play/fit';

const MIN_PX = 16;
const MAX_PX = 400;

/**
 * Gives the node the largest font size at which it stays inside its parent. `_text` is what the node shows:
 * naming it here is what makes the attachment run again when it changes.
 */
export function fitText(_text: string): Attachment<HTMLElement> {
  return (node) => {
    const box = node.parentElement;
    if (box === null) return;

    const fits = (size: number): boolean => {
      node.style.fontSize = `${size}px`;
      return node.scrollHeight <= box.clientHeight && node.scrollWidth <= box.clientWidth;
    };

    const fit = (): void => {
      node.style.overflowWrap = 'normal';
      const size = largestFit(MIN_PX, MAX_PX, fits);
      // The search ends on its last guess, which is not always the answer.
      if (!fits(size)) node.style.overflowWrap = 'anywhere';
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    // The text gets wider or narrower once its own font replaces the fallback.
    let mounted = true;
    void document.fonts.ready.then(() => {
      if (mounted) fit();
    });

    return () => {
      mounted = false;
      observer.disconnect();
    };
  };
}
