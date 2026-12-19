import type { BarcodeFormat } from '../../domain/models/card';

export function checkDigit(digits: string): string {
  const sum = [...digits]
    .reverse()
    .reduce(
      (total, digit, index) =>
        total + Number(digit) * (index % 2 === 0 ? 3 : 1),
      0,
    );
  return String((10 - (sum % 10)) % 10);
}
export function expandUpce(value: string): string {
  const [system, a, b, c, d, e, f, checksum] = value;
  if ('012'.includes(f))
    return `${system}${a}${b}${f}0000${c}${d}${e}${checksum}`;
  if (f === '3') return `${system}${a}${b}${c}00000${d}${e}${checksum}`;
  if (f === '4') return `${system}${a}${b}${c}${d}00000${e}${checksum}`;
  return `${system}${a}${b}${c}${d}${e}0000${f}${checksum}`;
}
export type ValidationError =
  'required' | 'length' | 'characters' | 'checksum' | 'tooLong';
export function validateBarcode(
  value: string,
  format: BarcodeFormat,
): ValidationError | null {
  if (!value.length) return 'required';
  if (format === 'QR_CODE') {
    if (
      [...value].some(
        (character) =>
          character.length === 1 &&
          character.charCodeAt(0) >= 0xd800 &&
          character.charCodeAt(0) <= 0xdfff,
      )
    )
      return 'characters';
    return new TextEncoder().encode(value).length > 1200 ? 'tooLong' : null;
  }
  if (value.length > 120) return 'tooLong';
  switch (format) {
    case 'EAN_13':
    case 'EAN_8':
    case 'UPC_A':
    case 'UPC_E': {
      const length = format === 'EAN_13' ? 13 : format === 'UPC_A' ? 12 : 8;
      if (/[^0-9]/.test(value) || (format === 'UPC_E' && !/^[01]/.test(value)))
        return 'characters';
      if (value.length !== length) return 'length';
      const expanded = format === 'UPC_E' ? expandUpce(value) : value;
      return checkDigit(expanded.slice(0, -1)) === expanded.at(-1)
        ? null
        : 'checksum';
    }
    case 'ITF':
      return /[^0-9]/.test(value)
        ? 'characters'
        : value.length % 2 || value.length < 2
          ? 'length'
          : null;
    case 'CODE39':
      return /[^0-9A-Z .$/+%-]/.test(value) ? 'characters' : null;
    case 'CODE93':
    case 'CODE128':
      return [...value].every((character) => character.charCodeAt(0) <= 127)
        ? null
        : 'characters';
  }
}
