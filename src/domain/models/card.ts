export const formats = [
  'CODE128',
  'CODE39',
  'CODE93',
  'EAN_13',
  'EAN_8',
  'UPC_A',
  'UPC_E',
  'ITF',
  'QR_CODE',
] as const;
export type BarcodeFormat = (typeof formats)[number];
export const formatLabels: Record<BarcodeFormat, string> = {
  CODE128: 'Code 128',
  CODE39: 'Code 39',
  CODE93: 'Code 93',
  EAN_13: 'EAN-13',
  EAN_8: 'EAN-8',
  UPC_A: 'UPC-A',
  UPC_E: 'UPC-E',
  ITF: 'ITF',
  QR_CODE: 'QR Code',
};
export interface Card {
  id: string;
  name: string;
  color: string;
  barcode: string;
  format: BarcodeFormat;
  favorite: boolean;
  notes: string;
  createdAt: string;
  lastUsedAt: string | null;
  imageId?: string;
}
export interface MerchantImage {
  id: string;
  data: string;
}
export const colors = [
  '#155647',
  '#243c78',
  '#a53852',
  '#7a452a',
  '#5a3b87',
  '#36576b',
  '#a54b1d',
  '#262d34',
  '#8a2938',
  '#376b38',
];
export const defaultColor = colors[0];
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_SCAN_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_BACKUP_BYTES = 25 * 1024 * 1024;
