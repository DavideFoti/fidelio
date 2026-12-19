<script lang="ts">
  import { Search, Plus, ChevronRight } from '@lucide/svelte';
  import { merchants, type Merchant } from '../../domain/models/merchants';
  import type { T } from '../../i18n';
  import PageHeader from '../../components/navigation/PageHeader.svelte';
  let {
    t,
    back,
    choose,
  }: { t: T; back: () => void; choose: (merchant?: Merchant) => void } =
    $props();
  let query = $state('');
  let matching = $derived(
    merchants.filter((merchant) =>
      merchant.name
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
    ),
  );
</script>

<PageHeader title={t('merchants')} {back} label={t('back')} />
<section class="inner-screen">
  <div class="search-box">
    <Search size={20} /><input
      bind:value={query}
      aria-label={t('merchantSearch')}
      placeholder={t('merchantSearch')}
    />
  </div>
  <button class="method-row custom-row" onclick={() => choose()}
    ><span class="method-icon"><Plus size={25} /></span><strong
      >{t('custom')}</strong
    ><ChevronRight size={20} /></button
  >
  <div class="merchant-grid">
    {#each matching as merchant (merchant.name)}<button
        class="merchant-option"
        onclick={() => choose(merchant)}
        ><span style:background={merchant.color}
          >{merchant.name.slice(0, 1)}</span
        ><strong>{merchant.name}</strong></button
      >{/each}
  </div>
</section>
