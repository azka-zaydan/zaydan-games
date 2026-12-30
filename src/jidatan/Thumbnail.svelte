<script lang="ts">
  import type { CardMedia } from '../core/deck/types';
  import type { Pictures } from './pictures';

  interface Props {
    media: CardMedia | undefined;
    pictures: Pictures;
  }

  const { media, pictures }: Props = $props();

  let url = $state<string | null>(null); // null as well when the picture cannot be shown

  $effect(() => {
    let current = true;
    void pictures.url(media).then((found) => {
      if (current) url = found;
    });
    return () => {
      current = false;
    };
  });
</script>

{#if media && url !== null}
  <img
    src={url}
    alt=""
    loading="lazy"
    class="size-11 shrink-0 rounded-md object-cover"
    onerror={() => (url = null)}
  />
{/if}
