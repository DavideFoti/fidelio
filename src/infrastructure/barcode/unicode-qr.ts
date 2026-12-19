import { prepareZXingModule, writeBarcode } from 'zxing-wasm/writer';
import wasmUrl from 'zxing-wasm/writer/zxing_writer.wasm?url';
import { loadImage } from '../../utils/images';

prepareZXingModule({
  overrides: {
    locateFile: (path, prefix) =>
      path.endsWith('.wasm') ? wasmUrl : prefix + path,
  },
});

export async function renderUnicodeQr(
  canvas: HTMLCanvasElement,
  value: string,
): Promise<void> {
  const result = await writeBarcode(new TextEncoder().encode(value), {
    format: 'QRCode',
    options: 'eci=26,ecLevel=M',
    scale: 4,
    addQuietZones: true,
  });
  if (result.error || !result.image) throw new Error('QR encoding failed');
  const url = URL.createObjectURL(result.image);
  try {
    const image = await loadImage(url);
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    context.drawImage(image, 0, 0);
  } finally {
    URL.revokeObjectURL(url);
  }
}
