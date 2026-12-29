<script lang="ts">
  import { t } from '../i18n';
  import { applyUpdate, onUpdateReady } from '../pwa/register';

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
  class="page-gutter pointer-events-none fixed inset-x-0 bottom-0 pb-[max(1rem,env(safe-area-inset-bottom))]"
>
  {#if ready}
    <div
      class="pointer-events-auto mx-auto flex w-fit items-center gap-4 rounded-[10px] border border-ink bg-card py-2 pr-2 pl-4"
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
