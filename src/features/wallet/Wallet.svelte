<script lang="ts">
  import {
    Plus,
    Search,
    LayoutGrid,
    List,
    Wallet as WalletIcon,
    Star,
    X,
    ChevronDown,
    ShieldCheck,
  } from '@lucide/svelte';
  import type { Card, MerchantImage } from '../../domain/models/card';
  import type { Preferences, Sort } from '../../domain/models/preferences';
  import { filterCards } from '../../domain/models/wallet';
  import type { T } from '../../i18n';
  import CardTile from '../../components/cards/CardTile.svelte';
  let {
    cards,
    images,
    preferences,
    t,
    add,
    open,
    change,
  }: {
    cards: Card[];
    images: MerchantImage[];
    preferences: Preferences;
    t: T;
    add: () => void;
    open: (card: Card) => void;
    change: (value: Partial<Preferences>) => void;
  } = $props();
  let query = $state('');
  let filtered = $derived(
    filterCards(cards, query, preferences.sort, preferences.language),
  );
  let favorites = $derived(filtered.filter((card) => card.favorite));
  let others = $derived(filtered.filter((card) => !card.favorite));
  const imageFor = (card: Card) =>
    images.find((image) => image.id === card.imageId)?.data;
</script>

<section class="wallet-screen">
  <header class="wallet-header">
    <div>
      <div class="brand-lockup">
        <span class="brand-icon"
          ><WalletIcon size={20} strokeWidth={2.2} /></span
        ><span>fidelio<span class="brand-dot">.</span></span>
      </div>
      <p>{t('subtitle')}</p>
    </div>
    <button class="icon-button add-icon" onclick={add} aria-label={t('add')}
      ><Plus size={27} strokeWidth={2.25} /></button
    >
  </header>
  <div class="search-box">
    <Search size={20} /><input
      aria-label={t('search')}
      placeholder={t('search')}
      bind:value={query}
    />{#if query}<button
        class="clear-button"
        aria-label={t('close')}
        onclick={() => (query = '')}><X size={18} /></button
      >{/if}
  </div>
  <div class="wallet-toolbar">
    <div class="wallet-count">
      <h1>{t('wallet')}</h1>
      <span>{cards.length} {t(cards.length === 1 ? 'card' : 'cards')}</span>
    </div>
    <div class="toolbar-actions">
      <label class="sort-control"
        ><span class="sr-only">{t('sort')}</span><select
          value={preferences.sort}
          onchange={(e) => change({ sort: e.currentTarget.value as Sort })}
          ><option value="used">{t('used')}</option><option value="created"
            >{t('created')}</option
          ><option value="name">{t('name')}</option></select
        ><ChevronDown size={16} /></label
      >
      <div class="toggle-group" aria-label={t('layout')}>
        <button
          class:selected={preferences.layout === 'grid'}
          aria-label={t('grid')}
          aria-pressed={preferences.layout === 'grid'}
          onclick={() => change({ layout: 'grid' })}
          ><LayoutGrid size={18} /></button
        ><button
          class:selected={preferences.layout === 'list'}
          aria-label={t('list')}
          aria-pressed={preferences.layout === 'list'}
          onclick={() => change({ layout: 'list' })}><List size={20} /></button
        >
      </div>
    </div>
  </div>
  {#if cards.length === 0}
    <div class="empty-state">
      <div class="empty-art" aria-hidden="true">
        <div class="empty-back"><span></span></div>
        <div class="empty-front">
          <WalletIcon size={32} strokeWidth={1.65} /><span class="empty-lines"
            ><i></i><i></i></span
          ><Star size={18} />
        </div>
        <span class="empty-plus"><Plus size={22} strokeWidth={2.5} /></span>
      </div>
      <h2>{t('emptyTitle')}</h2>
      <p>{t('emptyBody')}</p>
      <button class="button primary" onclick={add}
        ><Plus size={21} />{t('firstCard')}</button
      ><span class="private-label"><ShieldCheck size={16} />{t('secure')}</span>
    </div>
  {:else if filtered.length === 0}<div class="no-results">
      <Search size={30} />
      <h2>{t('noMatches')}</h2>
      <p>{t('trySearch')}</p>
    </div>
  {:else}
    {#if favorites.length}<section class="card-section">
        <h2><Star size={17} />{t('favorites')}</h2>
        <div
          class="card-layout"
          class:list-layout={preferences.layout === 'list'}
        >
          {#each favorites as card (card.id)}<CardTile
              {card}
              image={imageFor(card)}
              {t}
              list={preferences.layout === 'list'}
              open={() => open(card)}
            />{/each}
        </div>
      </section>{/if}
    {#if others.length}<section class="card-section">
        <h2>{t(favorites.length ? 'additionalCards' : 'allCards')}</h2>
        <div
          class="card-layout"
          class:list-layout={preferences.layout === 'list'}
        >
          {#each others as card (card.id)}<CardTile
              {card}
              image={imageFor(card)}
              {t}
              list={preferences.layout === 'list'}
              open={() => open(card)}
            />{/each}
        </div>
      </section>{/if}
  {/if}
</section>
