<script lang="ts">
  import { creditParts } from '../core/media/credit';
  import type { Credit } from '../core/media/types';
  import { format, t } from '../i18n';

  interface Props {
    credit: Credit;
  }

  const { credit }: Props = $props();

  // The title is a link, so the line is split around it before anything is filled in: an author's name can hold
  // any text, that of a placeholder too.
  const parts = $derived(creditParts(credit));
  const around = $derived(t(parts.key).split('{title}').map((text) => format(text, parts.params)));
</script>

<!-- The padding makes the link large enough to tap without moving the text, and that of the line keeps it off what is around it. -->
<p class="py-3.5 text-sm leading-relaxed wrap-anywhere text-muted">
  {around[0]}<a
    href={credit.source}
    target="_blank"
    rel="noopener noreferrer"
    class="-mx-5 scroll-mb-40 px-5 py-3.5 text-cobalt underline decoration-1 underline-offset-4 hover:text-ink"
    >{credit.title}</a
  >{around[1]}
</p>
