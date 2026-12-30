/**
 * The video element GIFs play in: silent, over and over, without controls, and nothing to a screen reader. It is not
 * told to start by itself; whoever has it does that.
 */
export function createClipVideo(): HTMLVideoElement {
  const video = document.createElement('video');
  video.muted = true; // the attribute alone only counts for elements that come from markup
  video.setAttribute('preload', 'auto');
  video.setAttribute('aria-hidden', 'true');
  for (const name of ['muted', 'playsinline', 'loop', 'disableremoteplayback', 'disablepictureinpicture']) {
    video.setAttribute(name, '');
  }
  return video;
}
