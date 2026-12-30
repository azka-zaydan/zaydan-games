<script lang="ts">
  import type { GifProvider } from '../core/deck/types';
  import { t } from '../i18n';
  import GiphyMark from './GiphyMark.svelte';

  interface Props {
    provider: GifProvider;
  }

  const { provider }: Props = $props();
</script>

{#if provider === 'giphy'}
  <GiphyMark on="light" class="w-40" />
{:else}
  <p class="font-mono text-sm text-muted">{t(`gif.provider.${provider}`)}</p>
{/if}
