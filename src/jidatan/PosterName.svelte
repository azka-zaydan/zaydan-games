<script lang="ts">
  import { t } from '../i18n';

  interface Props {
    by: string; // whoever posted the GIF
  }

  const { by }: Props = $props();

  const [before, after] = t('play.gif.by').split('{by}');
</script>

<!-- A stranger chose the name, and it may hold characters that turn the direction of the text around it. -->
{before}<bdi>{by}</bdi>{after}
