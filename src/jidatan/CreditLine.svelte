<script lang="ts">
  import { creditParts, creditPieces } from '../core/media/credit';
  import type { Credit } from '../core/media/types';
  import { t } from '../i18n';

  interface Props {
    credit: Credit;
  }

  const { credit }: Props = $props();

  const pieces = $derived(creditPieces(t(creditParts(credit).key), credit));

  // The padding makes a link large enough to tap without moving the text.
  const LINK = 'clear-of-bar py-3.5 text-cobalt underline decoration-1 underline-offset-4 hover:text-ink';
  // The licence can come right after the title, so it reaches less far that way, or it would cover the title's end.
  const REACH = { title: '-mx-5 px-5', license: '-mr-5 -ml-2 pr-5 pl-2' };
</script>

<!-- The padding of the line keeps the links off what is around it. -->
<p class="py-3.5 text-sm leading-relaxed wrap-anywhere text-muted">
  {#each pieces as piece, i (i)}{#if piece.kind === 'text'}{piece.text}{:else}<a
        href={piece.href}
        target="_blank"
        rel="noopener noreferrer"
        class={[LINK, REACH[piece.kind]]}>{piece.text}</a
      >{/if}{/each}
</p>
