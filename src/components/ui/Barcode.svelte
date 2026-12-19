<script lang="ts">
  import type { BarcodeFormat } from '../../domain/models/card';
  import type { T } from '../../i18n';
  import { renderBarcode } from '../../infrastructure/barcode/generate';
  import { releaseCanvas } from '../../utils/images';
  let {
    value,
    format,
    t,
    onvalid,
  }: {
    value: string;
    format: BarcodeFormat;
    t: T;
    onvalid?: (valid: boolean, value: string, format: BarcodeFormat) => void;
  } = $props();
  let canvas = $state<HTMLCanvasElement>();
  let error = $state(false);
  let pending = $state(true);
  $effect(() => {
    const code = value,
      kind = format,
      target = canvas;
    if (!target) return;
    let active = true;
    pending = true;
    onvalid?.(false, code, kind);
    error = false;
    releaseCanvas(target);
    const detached = document.createElement('canvas');
    void renderBarcode(detached, code, kind)
      .then(() => {
        if (!active) return;
        target.width = detached.width;
        target.height = detached.height;
        const context = target.getContext('2d');
        if (!context) throw new Error('Canvas unavailable');
        context.drawImage(detached, 0, 0);
        pending = false;
        onvalid?.(true, code, kind);
      })
      .catch(() => {
        if (active) {
          releaseCanvas(target);
          pending = false;
          error = true;
          onvalid?.(false, code, kind);
        }
      })
      .finally(() => releaseCanvas(detached));
    return () => {
      active = false;
      releaseCanvas(target);
    };
  });
</script>

<div class:qr={format === 'QR_CODE'} class="barcode-visual">
  <canvas bind:this={canvas} class:hidden={pending || error} aria-hidden="true"
  ></canvas>
  {#if error}<p class="barcode-error" role="alert">{t('renderError')}</p>{/if}
  <p class="barcode-number">{value}</p>
</div>
