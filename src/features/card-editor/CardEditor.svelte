<script lang="ts">
  import { WalletConflictError } from '../../domain/repositories/wallet';
  import { untrack } from 'svelte';
  import { ImagePlus, Check, Star } from '@lucide/svelte';
  import type {
    Card,
    MerchantImage,
    BarcodeFormat,
  } from '../../domain/models/card';
  import { colors, formats, formatLabels } from '../../domain/models/card';
  import { validateBarcode } from '../../infrastructure/barcode/validation';
  import type { T } from '../../i18n';
  import { contrastingText } from '../../utils/color';
  import { createId } from '../../utils/id';
  import { acceptedImages, normalizeImage } from '../../utils/images';
  import Barcode from '../../components/ui/Barcode.svelte';
  import PageHeader from '../../components/navigation/PageHeader.svelte';
  import Confirm from '../../components/ui/Confirm.svelte';
  let {
    initial,
    initialImage,
    editing,
    t,
    back,
    save,
  }: {
    initial: Card;
    initialImage?: string;
    editing: boolean;
    t: T;
    back: () => void;
    save: (card: Card, image?: MerchantImage) => Promise<void>;
  } = $props();
  let draft = $state(untrack(() => ({ ...initial })));
  let image = $state(untrack(() => initialImage));
  let fileInput: HTMLInputElement;
  let imageChanged = $state(false),
    imageBusy = $state(false),
    submitting = $state(false),
    attempted = $state(false),
    confirm = $state(false);
  let renderedKey = $state<string>();
  let rendered = $derived(
    renderedKey === JSON.stringify([draft.format, draft.barcode]),
  );
  let error = $state('');
  let invalid = $derived(validateBarcode(draft.barcode, draft.format));
  function leave() {
    if (submitting || imageBusy) return;
    if (JSON.stringify(draft) !== JSON.stringify(initial) || imageChanged)
      confirm = true;
    else back();
  }
  async function pick(file: File) {
    imageBusy = true;
    error = '';
    try {
      image = await normalizeImage(file);
      imageChanged = true;
      draft.imageId = createId();
    } catch {
      error = t('imageInvalid');
    } finally {
      imageBusy = false;
    }
  }
  function removeImage() {
    if (imageBusy || submitting) return;
    image = undefined;
    draft.imageId = undefined;
    imageChanged = true;
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    attempted = true;
    error = '';
    if (!draft.name.trim() || invalid || !rendered || submitting || imageBusy)
      return;
    submitting = true;
    try {
      await save(
        { ...draft, name: draft.name.trim() },
        imageChanged && image && draft.imageId
          ? { id: draft.imageId, data: image }
          : undefined,
      );
    } catch (failure) {
      error = t(
        failure instanceof WalletConflictError ? 'walletConflict' : 'saveError',
      );
    } finally {
      submitting = false;
    }
  }
  function beforeUnload(event: BeforeUnloadEvent) {
    if (
      submitting ||
      imageBusy ||
      JSON.stringify(draft) !== JSON.stringify(initial) ||
      imageChanged
    ) {
      event.preventDefault();
      event.returnValue = '';
    }
  }
</script>

<svelte:window onbeforeunload={beforeUnload} />

<PageHeader
  title={t(editing ? 'edit' : 'newCard')}
  back={leave}
  label={t('back')}
  disabled={submitting || imageBusy}
/>
<form class="inner-screen editor-screen" onsubmit={submit} inert={submitting}>
  <div
    class="editor-brand"
    style:background={draft.color}
    style:--card-ink={contrastingText(draft.color)}
  >
    <span class="merchant-icon"
      >{#if image}<img src={image} alt="" />{:else}{draft.name
          .slice(0, 1)
          .toUpperCase() || 'F'}{/if}</span
    ><strong>{draft.name || t('merchant')}</strong><button
      class="icon-button glass"
      type="button"
      aria-label={t(draft.favorite ? 'unfavorite' : 'favorite')}
      aria-pressed={draft.favorite}
      onclick={() => (draft.favorite = !draft.favorite)}
      ><Star
        size={23}
        fill={draft.favorite ? 'currentColor' : 'none'}
      /></button
    >
  </div>
  <label class="field"
    >{t('merchant')}<input
      maxlength="100"
      placeholder={t('merchantPlaceholder')}
      bind:value={draft.name}
      aria-invalid={attempted && !draft.name.trim()}
    /></label
  >
  {#if attempted && !draft.name.trim()}<p class="error-text">
      {t('merchantRequired')}
    </p>{/if}
  <label class="field"
    >{t('format')}<select bind:value={draft.format}
      >{#each formats as format (format)}<option value={format}
          >{formatLabels[format]}</option
        >{/each}</select
    ></label
  >
  <label class="field"
    >{t('barcode')}<textarea
      class="barcode-input"
      rows="2"
      maxlength="1200"
      spellcheck="false"
      autocapitalize="off"
      bind:value={draft.barcode}
      inputmode={['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'ITF'].includes(
        draft.format,
      )
        ? 'numeric'
        : 'text'}
      aria-invalid={!!invalid && (attempted || draft.barcode.length > 0)}
    ></textarea></label
  >
  {#if invalid && (attempted || draft.barcode.length > 0)}<p
      class="error-text"
      role="alert"
    >
      {t(invalid)}
    </p>{/if}
  <div class="preview-panel">
    <span class="section-label">{t('preview')}</span>{#if !invalid}<Barcode
        value={draft.barcode}
        format={draft.format as BarcodeFormat}
        {t}
        onvalid={(valid, value, format) =>
          (renderedKey = valid ? JSON.stringify([format, value]) : undefined)}
      />{:else}<p>{t('previewHint')}</p>{/if}
  </div>
  <h2 class="section-heading">{t('brand')}</h2>
  <fieldset class="color-field">
    <legend>{t('color')}</legend>
    <div class="swatches">
      {#each colors as color (color)}<button
          type="button"
          class="swatch"
          style:background={color}
          aria-label={`${t('color')} ${color}`}
          aria-pressed={draft.color === color}
          onclick={() => (draft.color = color)}
          >{#if draft.color === color}<Check size={19} />{/if}</button
        >{/each}<label class="custom-color" title={t('customColor')}
        ><span class="sr-only">{t('customColor')}</span><input
          type="color"
          bind:value={draft.color}
        /></label
      >
    </div>
  </fieldset>
  {#if draft.imageId && !image}<p class="error-text">
      {t('missingImage')}
    </p>{/if}
  <div class="image-actions">
    <button
      class="button secondary"
      type="button"
      disabled={imageBusy}
      onclick={() => fileInput.click()}
      ><ImagePlus size={19} />{t(
        imageBusy ? 'photoLoading' : 'chooseImage',
      )}</button
    >{#if draft.imageId}<button
        class="text-button"
        type="button"
        disabled={imageBusy}
        onclick={removeImage}>{t('removeImage')}</button
      >{/if}
  </div>
  <input
    type="file"
    class="sr-only"
    tabindex="-1"
    accept={acceptedImages}
    bind:this={fileInput}
    aria-label={t('customImage')}
    onchange={(e) => {
      const file = e.currentTarget.files?.[0];
      if (file) void pick(file);
      e.currentTarget.value = '';
    }}
  />
  <label class="field"
    >{t('notes')} <span class="muted">({t('optional')})</span><textarea
      rows="3"
      maxlength="1000"
      bind:value={draft.notes}
    ></textarea></label
  >
  {#if error}<p class="error-text" role="alert">{error}</p>{/if}<button
    class="button primary full save-button"
    type="submit"
    disabled={submitting || imageBusy || (!invalid && !rendered)}
    ><Check size={21} />{t('save')}</button
  >
</form>
{#if confirm}<Confirm
    title={t('editDiscardTitle')}
    body={t('editDiscardBody')}
    cancel={t('cancel')}
    confirm={t('discard')}
    oncancel={() => (confirm = false)}
    onconfirm={back}
  />{/if}
