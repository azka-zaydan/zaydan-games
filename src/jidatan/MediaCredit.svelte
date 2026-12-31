<script lang="ts">
  import type { CardMedia } from '../core/deck/types';
  import type { Credit } from '../core/media/types';
  import CreditLine from './CreditLine.svelte';
  import type { Pictures } from './pictures';

  interface Props {
    media: CardMedia | undefined;
    pictures: Pictures;
  }

  const { media, pictures }: Props = $props();

  let credit = $state.raw<Credit | null>(null);

  $effect(() => {
    let current = true;
    void pictures.credit(media).then((found) => {
      if (current) credit = found;
    });
    return () => {
      current = false;
      credit = null; // nobody is credited for the picture of another
    };
  });
</script>

{#if media && credit}
  <CreditLine {credit} />
{/if}
