<script lang="ts">
  import { t } from '../i18n';
  import { applyUpdate, onUpdateReady } from '../pwa/register';

  interface Props {
    inline?: boolean; // in the flow where it is put, instead of fixed at the bottom of the page
  }

  const { inline = false }: Props = $props();

  let ready = $state(false);

  $effect(() =>
    onUpdateReady(() => {
      ready = true;
    }),
  );
</script>

<!-- The live region stays in the page so that filling it gets announced. -->
<div
  role="status"
  class={inline
    ? null
    : 'page-gutter pointer-events-none fixed inset-x-0 bottom-0 z-10 pb-[max(1rem,env(safe-area-inset-bottom))]'}
>
  {#if ready}
    <div
      class={[
        'flex items-center gap-4',
        inline
          ? 'mb-3 justify-between border-b border-hairline pb-3'
          : 'pointer-events-auto mx-auto w-fit rounded-[10px] border border-ink bg-card py-2 pr-2 pl-4',
      ]}
    >
      <p class="text-sm">{t('update.ready')}</p>
      <button
        type="button"
        class="min-h-11 cursor-pointer rounded-md bg-ink px-4 font-mono text-sm font-bold text-paper hover:bg-cobalt"
        onclick={applyUpdate}
      >
        {t('update.reload')}
      </button>
    </div>
  {/if}
</div>
