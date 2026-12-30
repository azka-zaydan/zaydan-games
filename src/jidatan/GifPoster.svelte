<script lang="ts">
  import type { CardMedia } from '../core/deck/types';
  import type { Pictures } from './pictures';
  import PosterName from './PosterName.svelte';

  interface Props {
    media: CardMedia | undefined;
    pictures: Pictures;
  }

  const { media, pictures }: Props = $props();

  let by = $state(''); // '' as well while the GIF is looked up, or when it cannot be found

  $effect(() => {
    let current = true;
    void pictures.clip(media).then((clip) => {
      if (current) by = clip?.by ?? '';
    });
    return () => {
      current = false;
      by = ''; // nobody is named for the GIF of another
    };
  });
</script>

{#if by !== ''}
  <p class="min-w-0 text-sm leading-relaxed wrap-anywhere text-muted"><PosterName {by} /></p>
{/if}
