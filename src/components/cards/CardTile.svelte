<script lang="ts">
  import { Star, ChevronRight } from '@lucide/svelte';
  import type { Card } from '../../domain/models/card';
  import type { T } from '../../i18n';
  import { contrastingText } from '../../utils/color';
  let {
    card,
    image,
    t,
    open,
    list = false,
  }: {
    card: Card;
    image?: string;
    t: T;
    open: () => void;
    list?: boolean;
  } = $props();
</script>

<button
  class="card-tile"
  class:list
  style:--card-color={card.color}
  style:--card-ink={contrastingText(card.color)}
  onclick={open}
  aria-label={`${t('useCard')} ${card.name}`}
>
  <div class="card-brand">
    <span class="merchant-icon"
      >{#if image}<img src={image} alt="" />{:else}{card.name
          .slice(0, 1)
          .toUpperCase()}{/if}</span
    >{#if card.favorite}<Star
        size={17}
        fill="currentColor"
        strokeWidth={1.6}
        class="favorite-star"
      />{/if}
  </div>
  <div class="card-info">
    <strong>{card.name}</strong><span
      >{card.barcode.length > 10
        ? `•••• ${card.barcode.slice(-4)}`
        : card.barcode}</span
    >
  </div>
  {#if list}<ChevronRight size={19} class="tile-chevron" />{/if}
</button>
