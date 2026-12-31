<script lang="ts">
  import { t } from '../i18n';

  interface Props {
    on: 'light' | 'dark'; // the background it is put on
    class: string; // has to set the width, and leaves some room around the mark
  }

  const { on, class: size }: Props = $props();

  // GIPHY's own files, which may not be altered. The one for light backgrounds brings a black plate of its own.
  const FILES = {
    light: { src: '/brand/giphy/powered-by-giphy-light.png', width: 641, height: 136 },
    dark: { src: '/brand/giphy/powered-by-giphy-dark.png', width: 641, height: 85 },
  } as const;
</script>

<img {...FILES[on]} lang="en" alt={t('gif.giphy.mark')} class={['h-auto max-w-none shrink-0', size]} />
