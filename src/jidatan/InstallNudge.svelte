<script lang="ts">
  import { onMount } from 'svelte';
  import { isIOS } from '../device/platform';
  import { t } from '../i18n';
  import { canPromptInstall, promptInstall } from '../pwa/prompt';
  import { settleGate } from './settle';

  interface Props {
    oncontinue: () => void;
  }

  const { oncontinue }: Props = $props();

  const IOS_STEPS = ['nudge.ios.how.1', 'nudge.ios.how.2', 'nudge.ios.how.3', 'nudge.ios.how.4'] as const;

  const ios = isIOS();
  // Read once: the button stays in place while the browser's own question is open.
  const installable = canPromptInstall();

  let asking = $state(false); // the browser's own question is open

  // Deaf at first, to the second tap of a double tap on the button that led here.
  const gate = settleGate(() => performance.now());
  gate.turn();

  let title: HTMLElement;

  // The button that led here is gone, and the focus with it.
  onMount(() => title.focus({ preventScroll: true }));

  function goOn(): void {
    if (gate.settled()) oncontinue();
  }

  // The browser's question has to be asked inside the tap itself.
  function install(): void {
    if (asking || !gate.settled()) return;
    asking = true;
    void promptInstall().then(oncontinue);
  }
</script>

<main class="page-gutter game-column flex flex-1 flex-col pt-6 roomy:pt-16">
  <h1
    bind:this={title}
    tabindex="-1"
    class="font-display text-5xl leading-none font-medium tracking-tight text-balance roomy:text-6xl"
  >
    {t('nudge.title')}
  </h1>
  <div class="mt-6 mb-8 max-w-[52ch] space-y-4 text-lg leading-relaxed text-pretty">
    {#if ios}
      <p>{t('nudge.ios')}</p>
      <p>{t('nudge.ios.separate')}</p>
      <p>{t('nudge.ios.how')}</p>
      <ol class="list-decimal space-y-1 pl-7 marker:font-mono marker:text-sm marker:text-muted">
        {#each IOS_STEPS as key (key)}
          <li class="pl-1">{t(key)}</li>
        {/each}
      </ol>
    {:else}
      <p>{t('nudge.other')}</p>
    {/if}
  </div>

  <div class="action-bar roomy:mt-12">
    <div class="action-row">
      <button type="button" class={installable ? 'btn-quiet' : 'btn-main'} onclick={goOn}>
        {t('nudge.continue')}
      </button>
      {#if installable}
        <button type="button" disabled={asking} class="btn-main" onclick={install}>{t('nudge.install')}</button>
      {/if}
    </div>
  </div>
</main>
