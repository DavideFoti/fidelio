import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import type { BarcodeFormat } from '../../domain/models/card';
import { validateBarcode } from './validation';

export async function renderBarcode(
  canvas: HTMLCanvasElement,
  value: string,
  format: BarcodeFormat,
): Promise<void> {
  const error = validateBarcode(value, format);
  if (error) throw new Error(error);
  if (format === 'QR_CODE') {
    // The qrcode package does not emit ECI indicators. For non-ASCII text,
    // use ZXing's explicit UTF-8 ECI 26 so readers don't need to guess encoding.
    if ([...value].some((character) => character.charCodeAt(0) > 127)) {
      const { renderUnicodeQr } = await import('./unicode-qr');
      await renderUnicodeQr(canvas, value);
      return;
    }
    await QRCode.toCanvas(canvas, value, {
      width: 420,
      margin: 4,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    });
    return;
  }
  if (format === 'CODE93') {
    const { code93, code93ext } = await import('@bwip-js/browser');
    const standard = !/[^0-9A-Z .$/+%-]/.test(value);
    const encode = standard ? code93 : code93ext;
    encode(canvas, {
      bcid: standard ? 'code93' : 'code93ext',
      includecheck: true,
      text: value,
      scale: 3,
      height: 26,
      paddingwidth: 12,
      paddingheight: 5,
      backgroundcolor: 'FFFFFF',
      barcolor: '000000',
    });
    return;
  }
  const jsFormats = {
    CODE128: 'CODE128',
    CODE39: 'CODE39',
    EAN_13: 'EAN13',
    EAN_8: 'EAN8',
    UPC_A: 'UPC',
    UPC_E: 'UPCE',
    ITF: 'ITF',
  } as const;
  JsBarcode(canvas, value, {
    format: jsFormats[format],
    width: 3,
    height: 108,
    margin: 12,
    marginLeft: 36,
    marginRight: 36,
    displayValue: false,
    background: '#ffffff',
    lineColor: '#000000',
  });
}
