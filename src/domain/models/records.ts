import { formats, type Card, type MerchantImage } from './card';
import { defaults, type Preferences } from './preferences';
import { validateBarcode } from '../../infrastructure/barcode/validation';
import { isSafeImage } from '../../utils/images';

export const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown, max: number): x is string =>
  typeof x === 'string' && x.length <= max;
const id = (x: unknown): x is string =>
  str(x, 100) && !!x.length && !/[^a-zA-Z0-9_-]/.test(x);
export const date = (x: unknown): x is string =>
  str(x, 24) &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x) &&
  !Number.isNaN(Date.parse(x)) &&
  new Date(x).toISOString() === x;
export function parsePreferences(value: unknown): Preferences {
  if (
    !isRecord(value) ||
    !['auto', 'light', 'dark'].some((option) => option === value.theme) ||
    !['grid', 'list'].some((option) => option === value.layout) ||
    !['name', 'created', 'used'].some((option) => option === value.sort) ||
    !['en', 'it'].some((option) => option === value.language)
  )
    throw new Error('invalidBackup');
  return {
    theme: value.theme,
    layout: value.layout,
    sort: value.sort,
    language: value.language,
  } as Preferences;
}
export function parseCard(input: unknown, allowLegacy = false): Card {
  const value =
    isRecord(input) && allowLegacy
      ? {
          ...input,
          notes: input.notes ?? '',
          lastUsedAt: input.lastUsedAt ?? null,
        }
      : input;
  if (
    !isRecord(value) ||
    !id(value.id) ||
    !str(value.name, 100) ||
    !value.name.trim() ||
    !str(value.color, 7) ||
    !/^#[0-9a-f]{6}$/i.test(value.color) ||
    !str(value.barcode, 1200) ||
    !formats.some((format) => format === value.format) ||
    typeof value.favorite !== 'boolean' ||
    !str(value.notes, 1000) ||
    !date(value.createdAt) ||
    (value.lastUsedAt !== null && !date(value.lastUsedAt)) ||
    (value.imageId !== undefined && !id(value.imageId))
  )
    throw new Error('invalidBackup');
  const card = {
    id: value.id,
    name: value.name,
    color: value.color,
    barcode: value.barcode,
    format: value.format,
    favorite: value.favorite,
    notes: value.notes,
    createdAt: value.createdAt,
    lastUsedAt: value.lastUsedAt,
    imageId: value.imageId,
  } as Card;
  if (
    validateBarcode(card.barcode, card.format) &&
    !(allowLegacy && legacyBarcodeValue(card.barcode, card.format))
  )
    throw new Error('invalidBackup');
  return card;
}
export function parseImage(value: unknown): MerchantImage {
  if (!isRecord(value) || !id(value.id) || !isSafeImage(value.data))
    throw new Error('invalidBackup');
  return { id: value.id, data: value.data };
}

// Preserve records accepted by the original implementation, even if they must
// now be corrected before barcode generation. A fresh save uses strict rules.
function legacyBarcodeValue(value: string, format: Card['format']): boolean {
  if (format === 'QR_CODE')
    return !!value.length && new TextEncoder().encode(value).length <= 1200;

  return false;
}

export function normalizePreferences(value: unknown): Preferences {
  const fallback = defaults();
  if (!isRecord(value)) return fallback;
  for (const key of ['theme', 'layout', 'sort', 'language'] as const) {
    const candidate = { ...fallback, [key]: value[key] };
    try {
      Object.assign(fallback, parsePreferences(candidate));
    } catch {
      /* Keep the default for this field. */
    }
  }
  return fallback;
}
export function normalizeStoredCard(card: Card): Card {
  return {
    ...card,
    notes: card.notes ?? '',
    lastUsedAt: card.lastUsedAt ?? null,
  };
}
