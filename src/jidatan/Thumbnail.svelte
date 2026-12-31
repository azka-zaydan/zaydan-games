<script lang="ts">
  import type { CardMedia } from '../core/deck/types';
  import { t } from '../i18n';
  import type { Pictures } from './pictures';

  interface Props {
    media: CardMedia | undefined;
    pictures: Pictures;
    gone?: boolean; // a built-in picture that this version of the game does not have any more
  }

  let { media, pictures, gone = $bindable(false) }: Props = $props();

  let url = $state<string | null>(null); // null as well when the picture cannot be shown

  $effect(() => {
    let current = true;
    void pictures.url(media).then((found) => {
      if (!current) return;
      url = found;
      // Finding no stored picture can also mean that storage does not answer right now.
      gone = media?.kind === 'preset' && found === null;
    });
    return () => {
      current = false;
      url = null; // a picture is not shown in the place of another
      gone = false;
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
{:else if media?.kind === 'gif'}
  <!-- Also while the GIF is looked up, which can take a while: the card does have one. -->
  <span
    class="flex size-11 shrink-0 items-center justify-center rounded-md border border-hairline font-mono text-sm text-muted"
  >
    {t('editor.gif.badge')}
  </span>
{/if}
