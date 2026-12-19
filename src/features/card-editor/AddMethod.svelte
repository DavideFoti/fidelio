<script lang="ts">
  import {
    ScanBarcode,
    ImagePlus,
    Keyboard,
    ChevronRight,
  } from '@lucide/svelte';
  import type { T } from '../../i18n';
  import PageHeader from '../../components/navigation/PageHeader.svelte';
  import { acceptedImages } from '../../utils/images';
  let {
    t,
    back,
    scan,
    manual,
    photo,
    error,
    busy,
  }: {
    t: T;
    back: () => void;
    scan: () => void;
    manual: () => void;
    photo: (file: File) => void;
    error: string;
    busy: boolean;
  } = $props();
  let input: HTMLInputElement;
</script>

<PageHeader title={t('newCard')} {back} label={t('back')} />
<section class="inner-screen">
  <div class="section-intro"><h2>{t('chooseMethod')}</h2></div>
  <div class="method-stack">
    <button class="method-row" onclick={scan} disabled={busy}
      ><span class="method-icon"><ScanBarcode size={25} /></span><span
        ><strong>{t('scan')}</strong><small>{t('scanDesc')}</small></span
      ><ChevronRight size={20} /></button
    >
    <button class="method-row" onclick={() => input.click()} disabled={busy}
      ><span class="method-icon"><ImagePlus size={25} /></span><span
        ><strong>{t('importImage')}</strong><small>{t('imageDesc')}</small
        ></span
      ><ChevronRight size={20} /></button
    >
    <button class="method-row" onclick={manual} disabled={busy}
      ><span class="method-icon"><Keyboard size={25} /></span><span
        ><strong>{t('manual')}</strong><small>{t('manualDesc')}</small></span
      ><ChevronRight size={20} /></button
    >
  </div>
  <input
    class="sr-only"
    tabindex="-1"
    type="file"
    accept={acceptedImages}
    bind:this={input}
    aria-label={t('imageFile')}
    onchange={(e) => {
      const file = e.currentTarget.files?.[0];
      if (file) photo(file);
      e.currentTarget.value = '';
    }}
  />
  {#if busy}<p role="status">{t('scanningImage')}</p>{/if}{#if error}<p
      class="error-text"
      role="alert"
    >
      {error}
    </p>{/if}
</section>
