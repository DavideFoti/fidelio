import { describe, expect, it } from 'vitest';
import {
  checkDigit,
  expandUpce,
  validateBarcode,
} from '../../src/infrastructure/barcode/validation';
import type { BarcodeFormat } from '../../src/domain/models/card';
const cases: [BarcodeFormat, string, string][] = [
  ['CODE128', '0001234', 'è'],
  ['CODE39', 'ABC-001', 'abc'],
  ['CODE93', 'abc-001', 'è'],
  ['EAN_13', '4006381333931', '4006381333932'],
  ['EAN_8', '96385074', '96385075'],
  ['UPC_A', '036000291452', '036000291453'],
  ['UPC_E', '04252614', '04252615'],
  ['ITF', '00123456', '123'],
  ['QR_CODE', 'https://example.test/0001', ''],
];
describe('barcode validation', () => {
  it.each(cases)('validates %s', (format, valid, invalid) => {
    expect(validateBarcode(valid, format)).toBeNull();
    expect(validateBarcode(invalid, format)).not.toBeNull();
  });
  it('validates retail check digits and preserves leading zeroes', () => {
    expect(checkDigit('03600029145')).toBe('2');
    expect(expandUpce('04252614')).toBe('042100005264');
    expect(validateBarcode('00000000', 'EAN_8')).toBeNull();
    expect(validateBarcode('0000000000000', 'EAN_13')).toBeNull();
  });
  it('rejects length and character errors', () => {
    expect(validateBarcode('123', 'EAN_13')).toBe('length');
    expect(validateBarcode('12A4', 'ITF')).toBe('characters');
    expect(validateBarcode('a'.repeat(1201), 'QR_CODE')).toBe('tooLong');
  });
});

it('rejects final line separators in Code 39 and numeric formats and lone Unicode surrogates', () => {
  expect(validateBarcode('ABC\n', 'CODE39')).toBe('characters');
  expect(validateBarcode('123\n', 'ITF')).toBe('characters');
  expect(validateBarcode('400638133393\n', 'EAN_13')).toBe('characters');
  expect(validateBarcode('\ud800', 'QR_CODE')).toBe('characters');
  expect(validateBarcode('😀\u0000è', 'QR_CODE')).toBeNull();
});
