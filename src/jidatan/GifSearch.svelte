<script lang="ts">
  import { untrack } from 'svelte';
  import type { GifProvider } from '../core/deck/types';
  import type { Clip } from '../core/media/gif';
  import { t } from '../i18n';
  import GifPanel from './GifPanel.svelte';
  import type { Gifs } from './gifs';

  interface Props {
    idPrefix: string; // tells the ids of two searches on one screen apart
    text: string; // what the query starts out as
    gifs: Gifs;
    providers: readonly GifProvider[]; // that can be searched, at least one, in the order of their tabs
    onpick: (clip: Clip) => void;
    onclose: () => void;
  }

  const { idPrefix, text, gifs, providers, onpick, onclose }: Props = $props();

  const tabbed = $derived(providers.length > 1);
  let selected = $state(untrack(() => providers[0]));

  const tabId = (provider: GifProvider) => `${idPrefix}-gif-tab-${provider}`;
  const panelId = (provider: GifProvider) => `${idPrefix}-gif-panel-${provider}`;

  // The focus goes along: it may be in the panel that is hidden now, and not every browser focuses a tapped button.
  function select(provider: GifProvider): void {
    selected = provider;
    document.getElementById(tabId(provider))?.focus();
  }

  function onkeydown(event: KeyboardEvent): void {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const at = providers.indexOf(selected);
    const last = providers.length - 1;
    const to = {
      ArrowLeft: at === 0 ? last : at - 1,
      ArrowRight: at === last ? 0 : at + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    select(providers[to]);
  }
</script>

{#if tabbed}
  <div role="tablist" aria-label={t('gif.tabs')} class="mt-2 flex gap-4 border-b border-hairline">
    {#each providers as provider (provider)}
      <button
        id={tabId(provider)}
        type="button"
        role="tab"
        aria-selected={provider === selected}
        aria-controls={panelId(provider)}
        tabindex={provider === selected ? 0 : -1}
        class={[
          'scroll-mb-40 -mb-px min-h-11 min-w-11 cursor-pointer border-b-2 font-mono text-sm disabled:cursor-default disabled:text-muted',
          provider === selected ? 'border-cobalt text-cobalt' : 'border-transparent text-muted hover:text-ink',
        ]}
        onclick={() => select(provider)}
        {onkeydown}
      >
        {t(`gif.provider.${provider}`)}
      </button>
    {/each}
  </div>
{/if}
<!-- All of them stay in the page, so that each still has its results when its tab is selected again. -->
{#each providers as provider (provider)}
  <div
    id={panelId(provider)}
    role={tabbed ? 'tabpanel' : undefined}
    aria-labelledby={tabbed ? tabId(provider) : undefined}
    hidden={provider !== selected}
  >
    <GifPanel idPrefix="{idPrefix}-{provider}" {text} {gifs} {provider} {onpick} {onclose} />
  </div>
{/each}
