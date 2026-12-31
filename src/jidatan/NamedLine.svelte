<script lang="ts">
  import { t, type MessageKey } from '../i18n';

  interface Props {
    line: MessageKey; // a text with `{name}` in it
    name: string; // of a deck
  }

  const { line, name }: Props = $props();

  const [before, after] = $derived(t(line).split('{name}'));
</script>

<!-- A deck can come from a stranger, and its name may hold characters that turn the direction of the text around it. -->
{before}<bdi>{name}</bdi>{after}
