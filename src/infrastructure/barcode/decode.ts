import {
  prepareZXingModule,
  readBarcodes,
  type ReaderOptions,
  type ReadOutputBarcodeFormat,
  type ReadResult,
} from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import type { BarcodeFormat } from '../../domain/models/card';
import { loadImage, releaseCanvas } from '../../utils/images';
import { validateBarcode } from './validation';

export interface ScanResult {
  value: string;
  format: BarcodeFormat;
}

prepareZXingModule({
  overrides: {
    locateFile: (path, prefix) =>
      path.endsWith('.wasm') ? wasmUrl : prefix + path,
  },
});

const supportedFormats: Partial<
  Record<ReadOutputBarcodeFormat, BarcodeFormat>
> = {
  Code128: 'CODE128',
  Code39: 'CODE39',
  Code39Std: 'CODE39',
  Code39Ext: 'CODE39',
  Code93: 'CODE93',
  EAN13: 'EAN_13',
  EAN8: 'EAN_8',
  UPCA: 'UPC_A',
  UPCE: 'UPC_E',
  ITF: 'ITF',
  ITF14: 'ITF',
  QRCode: 'QR_CODE',
  QRCodeModel1: 'QR_CODE',
  QRCodeModel2: 'QR_CODE',
};

const options: ReaderOptions = {
  formats: [
    'Code128',
    'Code39Std',
    'Code93',
    'EAN13',
    'EAN8',
    'UPCA',
    'UPCE',
    'ITF',
    'QRCodeModel1',
    'QRCodeModel2',
  ],
  textMode: 'Plain',
  tryHarder: true,
  maxNumberOfSymbols: 1,
};

export class UnsupportedBarcodeError extends Error {
  constructor() {
    super('Unsupported barcode data');
    this.name = 'UnsupportedBarcodeError';
  }
}

export function scanResult(result: ReadResult): ScanResult | undefined {
  const format = supportedFormats[result.format];
  if (!result.isValid || !format) return undefined;
  if (
    result.sequenceSize > 1 ||
    result.sequenceIndex >= 0 ||
    ['GS1', 'ISO15434', 'UnknownECI'].includes(result.contentType) ||
    (format === 'CODE128' && /^\]C[12]/.test(result.symbologyIdentifier)) ||
    (format === 'QR_CODE' && result.hasECI && result.contentType !== 'Text')
  ) {
    throw new UnsupportedBarcodeError();
  }
  let value = result.text;
  let detectedFormat = format;
  if (format === 'UPC_E') {
    if (value.length !== 8) {
      // The decoder reports normalized GTIN in text; the printed symbol is stored in metadata.
      let extra: unknown;
      try {
        extra = JSON.parse(result.extra || '{}');
      } catch {
        throw new UnsupportedBarcodeError();
      }
      if (
        typeof extra !== 'object' ||
        extra === null ||
        !('UPCE' in extra) ||
        typeof extra.UPCE !== 'string'
      )
        throw new UnsupportedBarcodeError();
      value = extra.UPCE;
    }
  } else if (
    (format === 'UPC_A' || format === 'EAN_13') &&
    /^0[0-9]{12}$/.test(value)
  ) {
    // UPC-A and zero-prefixed EAN-13 are optically equivalent.
    value = value.slice(1);
    detectedFormat = 'UPC_A';
  } else if (format === 'QR_CODE' && !result.hasECI) {
    // Preserve UTF-8 text (including controls and BOM) without a charset guess.
    // Other recognized text encodings can be transcoded to UTF-8 with ECI.
    try {
      value = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        result.bytes,
      );
    } catch {
      if (result.contentType !== 'Text') throw new UnsupportedBarcodeError();
    }
  } else if (['CODE128', 'CODE93', 'CODE39'].includes(format)) {
    if (result.bytes.some((byte) => byte > 127))
      throw new UnsupportedBarcodeError();
    value = String.fromCharCode(...result.bytes);
  }
  if (validateBarcode(value, detectedFormat))
    throw new UnsupportedBarcodeError();
  return { value, format: detectedFormat };
}

export async function decodeFrame(
  image: ImageData,
): Promise<ScanResult | undefined> {
  const results = await readBarcodes(image, options);
  for (const result of results) {
    const decoded = scanResult(result);
    if (decoded) return decoded;
  }
  return undefined;
}

export async function decodeImage(file: File): Promise<ScanResult> {
  const url = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');
  try {
    const image = await loadImage(url);
    const scale = Math.min(
      1,
      2560 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Image decoder unavailable');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const result = await decodeFrame(
      context.getImageData(0, 0, canvas.width, canvas.height),
    );
    if (!result) throw new Error('No supported barcode');
    return result;
  } finally {
    releaseCanvas(canvas);
    URL.revokeObjectURL(url);
  }
}
