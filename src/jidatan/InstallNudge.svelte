<script lang="ts">
  import { onMount } from 'svelte';
  import { isIOS } from '../device/platform';
  import { t } from '../i18n';
  import { canPromptInstall, promptInstall } from '../pwa/prompt';

  interface Props {
    oncontinue: () => void;
  }

  const { oncontinue }: Props = $props();

  const ios = isIOS();
  // Read once: the button stays in place while the browser's own question is open.
  const installable = canPromptInstall();

  let asking = $state(false); // the browser's own question is open

  let title: HTMLElement;

  // The button that led here is gone, and the focus with it.
  onMount(() => title.focus({ preventScroll: true }));

  // The browser's question has to be asked inside the tap itself.
  function install(): void {
    if (asking) return;
    asking = true;
    void promptInstall().then(oncontinue);
  }

  const MAIN =
    'min-h-12 shrink-0 cursor-pointer rounded-md bg-cobalt px-8 font-mono font-bold text-paper hover:bg-ink disabled:cursor-default disabled:bg-hairline disabled:text-muted';
  const QUIET =
    'min-h-11 min-w-11 cursor-pointer text-left font-mono text-sm text-cobalt underline decoration-1 underline-offset-4 hover:text-ink';
</script>

<main class="page-gutter mx-auto flex w-full max-w-[46rem] flex-1 flex-col pt-6 roomy:pt-16">
  <h1
    bind:this={title}
    tabindex="-1"
    class="font-display text-5xl leading-none font-medium tracking-tight roomy:text-6xl"
  >
    {t('nudge.title')}
  </h1>
  <div class="mt-6 mb-8 max-w-[52ch] space-y-4 text-lg leading-relaxed text-pretty">
    {#if ios}
      <p>{t('nudge.ios')}</p>
      <p>{t('nudge.ios.separate')}</p>
      <p>{t('nudge.ios.how')}</p>
    {:else}
      <p>{t('nudge.other')}</p>
    {/if}
  </div>

  <div
    class="sticky bottom-0 mt-auto flex items-center justify-between gap-4 border-t border-ink bg-paper pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
  >
    <button type="button" class={installable ? QUIET : [MAIN, 'ml-auto']} onclick={oncontinue}>
      {t('nudge.continue')}
    </button>
    {#if installable}
      <button type="button" disabled={asking} class={MAIN} onclick={install}>{t('nudge.install')}</button>
    {/if}
  </div>
</main>
