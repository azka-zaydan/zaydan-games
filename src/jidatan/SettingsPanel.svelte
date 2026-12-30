<script lang="ts">
  import type { SecondsPerCard, Settings, TiltMeans, TiltSetting, TurnSeconds } from '../core/settings';
  import { canVibrate } from '../device/haptics';
  import { isAndroid, prefersReducedMotion } from '../device/platform';
  import { t } from '../i18n';
  import { settingsSummary } from './summary';

  interface Props {
    settings: Settings;
    onchange: () => void; // the player changed a setting
  }

  let { settings = $bindable(), onchange }: Props = $props();

  type ChoiceKey = 'secondsPerCard' | 'turnSeconds' | 'sensitivity' | 'tiltMeans';
  type SwitchKey = 'jeda' | 'jawaban' | 'named' | 'fullscreen' | 'sound' | 'vibrate' | 'gifMotion';

  const SECONDS: readonly SecondsPerCard[] = [30, 60, 90, 120, null];
  const TURN_SECONDS: readonly TurnSeconds[] = [null, 60, 90, 120];
  const SENSITIVITIES: readonly TiltSetting[] = ['sensitif', 'normal', 'kalem', 'mati'];
  const TILT_MEANS: readonly TiltMeans[] = ['nunduk-benar', 'dongak-benar'];

  function set<K extends keyof Settings>(key: K, value: Settings[K]): void {
    settings[key] = value;
    onchange();
  }

  // Keeps a focused control clear of the bar at the bottom, also when that holds the update notice.
  const CLEAR_OF_BAR = 'scroll-mb-40';
  const INPUT = `${CLEAR_OF_BAR} size-5 shrink-0 cursor-pointer accent-cobalt`;
  // Blue means chosen, so hovering only underlines.
  const ROW =
    'flex min-h-11 cursor-pointer items-center gap-3 decoration-1 underline-offset-4 hover:underline has-checked:text-cobalt';
</script>

{#snippet helpLines(id: string, lines: readonly string[])}
  <div {id} class="max-w-[60ch] text-sm leading-relaxed text-pretty text-muted">
    {#each lines as line (line)}
      <p>{line}</p>
    {/each}
  </div>
{/snippet}

{#snippet choice<K extends ChoiceKey>(key: K, value: Settings[K], label: string)}
  <label class={ROW}>
    <input
      type="radio"
      name={key}
      value={String(value)}
      checked={settings[key] === value}
      onchange={() => set(key, value)}
      class={INPUT}
    />
    {label}
  </label>
{/snippet}

<!-- The label is the legend as well, so the name is on the screen once. -->
{#snippet toggle(key: SwitchKey, help: readonly string[] = [])}
  <div class="border-t border-hairline py-2">
    <fieldset class="min-w-0">
      <legend class="w-full">
        <label class={ROW}>
          <input
            type="checkbox"
            checked={settings[key]}
            aria-describedby={help.length === 0 ? undefined : `${key}-help`}
            onchange={(event) => set(key, event.currentTarget.checked)}
            class={INPUT}
          />
          {t(`settings.${key}`)}
        </label>
      </legend>
      {#if help.length > 0}
        <div class="pb-2 pl-8">{@render helpLines(`${key}-help`, help)}</div>
      {/if}
    </fieldset>
  </div>
{/snippet}

<details class="group mb-8 border-y border-hairline">
  <summary
    class={[
      'flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-3 hover:text-cobalt [&::-webkit-details-marker]:hidden',
      CLEAR_OF_BAR,
    ]}
  >
    <span class="flex flex-1 flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <span class="font-display text-2xl leading-tight font-medium">{t('settings.title')}</span>
      <span class="font-mono text-sm text-muted">{settingsSummary(settings)}</span>
    </span>
    <!-- An arrow that points down, and up once the panel is open. -->
    <span
      aria-hidden="true"
      class="mx-1 size-2.5 shrink-0 -translate-y-0.5 rotate-45 border-r-2 border-b-2 group-open:translate-y-0.5 group-open:-rotate-135"
    ></span>
  </summary>

  <div class="border-t border-hairline py-4">
    <fieldset class="min-w-0">
      <legend class="font-mono text-sm text-muted">{t('settings.seconds')}</legend>
      <div class="mt-1 grid grid-cols-2 gap-x-6 sm:flex sm:flex-wrap">
        {#each SECONDS as n (n)}
          {@render choice(
            'secondsPerCard',
            n,
            n === null ? t('settings.seconds.none') : t('settings.seconds.value', { n }),
          )}
        {/each}
      </div>
    </fieldset>
  </div>

  <div class="border-t border-hairline py-4">
    <fieldset class="min-w-0" aria-describedby="turnSeconds-help">
      <legend class="font-mono text-sm text-muted">{t('settings.turn')}</legend>
      <div class="mt-1 grid grid-cols-2 gap-x-6 sm:flex sm:flex-wrap">
        {#each TURN_SECONDS as n (n)}
          {@render choice('turnSeconds', n, n === null ? t('settings.turn.none') : t('settings.seconds.value', { n }))}
        {/each}
      </div>
      {@render helpLines(
        'turnSeconds-help',
        settings.named ? [t('settings.turn.help'), t('settings.turn.named')] : [t('settings.turn.help')],
      )}
    </fieldset>
  </div>

  {@render toggle('jeda', [t('settings.jeda.help')])}
  {@render toggle(
    'jawaban',
    settings.named ? [t('settings.jawaban.help'), t('settings.jawaban.named')] : [t('settings.jawaban.help')],
  )}
  {@render toggle('named', [t('settings.named.help')])}

  <div class="border-t border-hairline py-4">
    <fieldset class="min-w-0" aria-describedby="sensitivity-help">
      <legend class="font-mono text-sm text-muted">{t('settings.sensitivity')}</legend>
      <div class="mt-1 grid grid-cols-2 gap-x-6 sm:flex sm:flex-wrap">
        {#each SENSITIVITIES as level (level)}
          {@render choice('sensitivity', level, t(`settings.sensitivity.${level}`))}
        {/each}
      </div>
      {@render helpLines('sensitivity-help', [t('settings.sensitivity.help')])}
    </fieldset>
  </div>

  <div class="border-t border-hairline py-4">
    <fieldset class="min-w-0">
      <legend class="font-mono text-sm text-muted">{t('settings.tiltMeans')}</legend>
      <!-- Side by side only where both fit on one line. -->
      <div class="mt-1 grid grid-cols-[repeat(auto-fit,minmax(9.75rem,1fr))] gap-x-6 sm:flex sm:flex-wrap">
        {#each TILT_MEANS as means (means)}
          {@render choice('tiltMeans', means, t(`settings.tiltMeans.${means}`))}
        {/each}
      </div>
    </fieldset>
  </div>

  {#if isAndroid()}
    {@render toggle('fullscreen')}
  {/if}
  {@render toggle('sound')}
  {#if canVibrate()}
    {@render toggle('vibrate')}
  {/if}
  {@render toggle('gifMotion', prefersReducedMotion() ? [t('settings.gifMotion.note')] : [])}
</details>
