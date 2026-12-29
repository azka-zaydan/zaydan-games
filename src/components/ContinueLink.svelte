<script lang="ts">
  import { loadLastGame } from '../data/prefs';
  import { t } from '../i18n';
  import { GAMES, gamePath, type GameEntry } from '../lib/games';

  let game = $state<GameEntry>();

  $effect(() => {
    void loadLastGame().then((slug) => {
      game = GAMES.find((entry) => entry.slug === slug && entry.status === 'ready');
    });
  });
</script>

<!-- As tall as the link from the start, so nothing moves when it appears. -->
<div class="min-h-11">
  {#if game}
    <a href={gamePath(game)} class="link-quiet">{t('hub.continue', { game: t(game.titleKey) })}</a>
  {/if}
</div>
