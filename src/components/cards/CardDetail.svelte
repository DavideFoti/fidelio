<script lang="ts">
  import { onMount } from 'svelte';
  import {
    Star,
    Maximize,
    Pencil,
    Trash2,
    Minimize,
    Wallet,
  } from '@lucide/svelte';
  import type { Card } from '../../domain/models/card';
  import { formatLabels } from '../../domain/models/card';
  import type { T } from '../../i18n';
  import { contrastingText } from '../../utils/color';
  import Barcode from '../ui/Barcode.svelte';
  import Confirm from '../ui/Confirm.svelte';
  import PageHeader from '../navigation/PageHeader.svelte';
  import { keepScreenAwake } from '../../utils/wake-lock';
  let {
    card,
    image,
    t,
    back,
    favorite,
    edit,
    remove,
    busy = false,
  }: {
    card: Card;
    image?: string;
    t: T;
    back: () => void;
    favorite: () => void;
    edit: () => void;
    remove: (expected: Card) => void;
    busy?: boolean;
  } = $props();
  let expanded = $state(false);
  let confirming = $state.raw<Card>();
  onMount(keepScreenAwake);
  function handleKey(event: KeyboardEvent) {
    if (event.key === 'Escape' && expanded) expanded = false;
  }
</script>

<svelte:window onkeydown={handleKey} />
{#if expanded}
  <section class="expanded-screen">
    <header>
      <h1>{card.name}</h1>
      <button
        class="icon-button plain"
        aria-label={t('close')}
        onclick={() => (expanded = false)}><Minimize size={25} /></button
      >
    </header>
    <div class="expanded-barcode">
      <Barcode value={card.barcode} format={card.format} {t} />
      <p>{t('expandHint')}</p>
    </div>
  </section>
{:else}
  <PageHeader title={t('cardDetails')} {back} label={t('back')} />
  <section class="inner-screen detail-screen">
    <div
      class="detail-brand"
      style:background={card.color}
      style:--card-ink={contrastingText(card.color)}
    >
      <span class="merchant-icon"
        >{#if image}<img src={image} alt="" />{:else}{card.name
            .slice(0, 1)
            .toUpperCase()}{/if}</span
      ><button
        class="icon-button glass"
        aria-label={t(card.favorite ? 'unfavorite' : 'favorite')}
        aria-pressed={card.favorite}
        disabled={busy}
        onclick={favorite}
        ><Star
          size={24}
          fill={card.favorite ? 'currentColor' : 'none'}
        /></button
      >
      <h2>{card.name}</h2>
      <span class="detail-brand-caption"><Wallet size={16} /> Fidelio</span>
    </div>
    <div class="detail-code">
      <div class="barcode-heading">
        <span>{formatLabels[card.format]}</span><button
          class="icon-button plain"
          onclick={() => (expanded = true)}
          aria-label={t('expand')}><Maximize size={22} /></button
        >
      </div>
      <Barcode value={card.barcode} format={card.format} {t} /><button
        class="button expand-button"
        onclick={() => (expanded = true)}
        ><Maximize size={18} />{t('expand')}</button
      >
    </div>
    <p class="checkout-hint">{t('checkoutHint')}</p>
    {#if card.notes}<div class="notes-panel">
        <h3>{t('notes')}</h3>
        <p>{card.notes}</p>
      </div>{/if}
    <div class="detail-actions">
      <button class="button secondary" disabled={busy} onclick={edit}
        ><Pencil size={19} />{t('edit')}</button
      ><button
        class="button secondary destructive"
        disabled={busy}
        onclick={() => (confirming = { ...card })}
        ><Trash2 size={19} />{t('delete')}</button
      >
    </div>
  </section>
{/if}
{#if confirming}<Confirm
    title={t('deleteCardTitle')}
    body={t('deleteCardBody')}
    cancel={t('cancel')}
    confirm={t('delete')}
    danger
    oncancel={() => (confirming = undefined)}
    onconfirm={() => {
      const expected = confirming;
      confirming = undefined;
      if (expected) remove(expected);
    }}
  />{/if}
