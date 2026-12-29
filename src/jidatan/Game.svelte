<script lang="ts">
  import type { Flip } from '../core/play/stage';
  import { DEFAULT_SETTINGS, type Settings } from '../core/settings';
  import { loadDeckIds, loadSettings, saveDeckIds, saveLastGame, saveSettings } from '../data/prefs';
  import { t } from '../i18n';
  import { PRESETS } from '../presets';
  import { browserDevices } from './devices';
  import Rekap from './Rekap.svelte';
  import { createRuntime, type Snapshot } from './runtime';
  import Setup from './Setup.svelte';
  import Stage from './Stage.svelte';

  // How long the setup waits for what was stored before it shows the defaults.
  const LOAD_MS = 1000;

  let settings = $state<Settings>({ ...DEFAULT_SETTINGS });
  let picked = $state<string[]>([]);
  let loaded = $state(false);
  let flip = $state<Flip>('none');
  let hasPlayed = $state(false);

  const runtime = createRuntime(browserDevices(), (next) => {
    snapshot = next;
  });
  // Replaced on every frame, so it is not made deeply reactive.
  let snapshot = $state.raw<Snapshot>(runtime.snapshot());
  const play = $derived(snapshot.play);
  const screen = $derived(play === null ? 'setup' : play.session.phase.name === 'rekap' ? 'rekap' : 'stage');

  $effect(() => () => runtime.close());

  $effect(() => {
    const giveUp = setTimeout(() => {
      loaded = true;
    }, LOAD_MS);
    void Promise.all([loadSettings(), loadDeckIds()]).then(([storedSettings, storedIds]) => {
      // Too late: the player may have changed something by now.
      if (loaded) return;
      settings = storedSettings;
      picked = storedIds.filter((id) => PRESETS.some((deck) => deck.id === id));
      loaded = true;
    });
    return () => clearTimeout(giveUp);
  });

  // Each screen starts at its top, wherever the one before it was scrolled to.
  $effect(() => {
    if (screen === 'stage') hasPlayed = true;
    else window.scrollTo(0, 0);
  });

  // Must reach the runtime inside the tap itself: browsers only unlock sensors and sound there.
  function start(): void {
    const decks = PRESETS.filter((deck) => picked.includes(deck.id));
    void runtime.start(decks, $state.snapshot(settings));
    void saveLastGame('jidatan');
  }
</script>

{#if !loaded}
  <p class="page-gutter pt-12">{t('jidatan.loading')}</p>
{:else if play === null}
  <Setup
    decks={PRESETS}
    bind:picked
    bind:settings
    returning={hasPlayed}
    onpick={() => void saveDeckIds($state.snapshot(picked))}
    onsettings={() => void saveSettings($state.snapshot(settings))}
    onstart={start}
  />
{:else if screen === 'rekap'}
  <Rekap session={play.session} onagain={(which) => void runtime.again(which)} onback={() => runtime.close()} />
{:else}
  <Stage
    {play}
    access={snapshot.access}
    now={snapshot.now}
    startedAt={snapshot.startedAt}
    bind:flip
    onact={(action, source) => runtime.act(action, source)}
  />
{/if}
