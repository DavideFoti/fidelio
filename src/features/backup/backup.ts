import { MAX_BACKUP_BYTES } from '../../domain/models/card';
import type { WalletData } from '../../domain/repositories/wallet';
import {
  date,
  isRecord,
  parseCard,
  parseImage,
  parsePreferences,
} from '../../domain/models/records';
import { createId } from '../../utils/id';
import { isSafeImage } from '../../utils/images';

export const BACKUP_VERSION = 1;
const MULTIPART_VERSION = 2;
const MAX_RECORDS = 10000;
export interface BackupPart {
  group: string;
  index: number;
  total: number;
}
export interface ParsedBackup extends WalletData {
  part?: BackupPart;
}
export interface PreparedBackup {
  url: string;
  filename: string;
  omittedImages: boolean;
  stale: boolean;
}

export function makeBackup(
  data: WalletData,
  part?: BackupPart,
  exportedAt = new Date().toISOString(),
): string {
  return JSON.stringify({
    version: part ? MULTIPART_VERSION : BACKUP_VERSION,
    exportedAt,
    cards: data.cards,
    images: data.images,
    preferences: data.preferences,
    ...(part ? { part } : {}),
  });
}

export function parseBackup(text: string): ParsedBackup {
  if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES)
    throw new Error('invalidBackup');
  const parsed: unknown = JSON.parse(text);
  if (
    !isRecord(parsed) ||
    ![BACKUP_VERSION, MULTIPART_VERSION].some(
      (version) => version === parsed.version,
    ) ||
    !date(parsed.exportedAt) ||
    !Array.isArray(parsed.cards) ||
    !Array.isArray(parsed.images) ||
    parsed.cards.length > MAX_RECORDS ||
    parsed.images.length > MAX_RECORDS
  )
    throw new Error('invalidBackup');
  const cards = parsed.cards.map((card) => parseCard(card, true));
  const images = parsed.images.map(parseImage);
  const imageIds = new Set(images.map((image) => image.id));
  if (
    new Set(cards.map((card) => card.id)).size !== cards.length ||
    imageIds.size !== images.length ||
    cards.some((card) => card.imageId && !imageIds.has(card.imageId))
  )
    throw new Error('invalidBackup');
  let part: BackupPart | undefined;
  if (parsed.version === MULTIPART_VERSION) {
    if (
      !isRecord(parsed.part) ||
      typeof parsed.part.group !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(parsed.part.group) ||
      typeof parsed.part.index !== 'number' ||
      typeof parsed.part.total !== 'number' ||
      !Number.isSafeInteger(parsed.part.index) ||
      !Number.isSafeInteger(parsed.part.total) ||
      parsed.part.total < 2 ||
      parsed.part.total > MAX_RECORDS ||
      parsed.part.index < 1 ||
      parsed.part.index > parsed.part.total
    )
      throw new Error('invalidBackup');
    part = {
      group: parsed.part.group,
      index: parsed.part.index,
      total: parsed.part.total,
    };
  } else if (parsed.part !== undefined) throw new Error('invalidBackup');
  return {
    cards,
    images,
    preferences: parsePreferences(parsed.preferences),
    ...(part ? { part } : {}),
  };
}

export function combineBackups(backups: ParsedBackup[]): ParsedBackup {
  if (backups.length === 1) return backups[0];
  const first = backups[0];
  if (
    !first?.part ||
    backups.length !== first.part.total ||
    backups.some(
      (backup) =>
        backup.part?.group !== first.part!.group ||
        backup.part.total !== first.part!.total ||
        JSON.stringify(backup.preferences) !==
          JSON.stringify(first.preferences),
    ) ||
    new Set(backups.map((backup) => backup.part?.index)).size !== backups.length
  ) {
    throw new Error('backupMissingParts');
  }
  const cards = new Map<string, WalletData['cards'][number]>();
  const images = new Map<string, WalletData['images'][number]>();
  for (const backup of backups) {
    for (const card of backup.cards) {
      if (cards.has(card.id)) throw new Error('invalidBackup');
      cards.set(card.id, card);
    }
    for (const image of backup.images) {
      const existing = images.get(image.id);
      if (existing && existing.data !== image.data)
        throw new Error('invalidBackup');
      images.set(image.id, image);
    }
  }
  return {
    cards: [...cards.values()],
    images: [...images.values()],
    preferences: first.preferences,
  };
}

const byteLength = (text: string) => new TextEncoder().encode(text).length;

// Partition before serializing the entire wallet to avoid a giant temporary
// string on iOS. Every part is accepted independently by the import parser.
export function makeBackupParts(
  data: WalletData,
  maxBytes = MAX_BACKUP_BYTES,
): string[] {
  const group = createId();
  const exportedAt = new Date().toISOString();
  const imagesById = new Map(data.images.map((image) => [image.id, image]));
  const parts: WalletData[] = [];
  let current: WalletData = {
    cards: [],
    images: [],
    preferences: data.preferences,
  };
  let used = new Set<string>();
  const allReferenced = new Set<string>();
  const overhead = byteLength(
    makeBackup(
      current,
      { group, index: MAX_RECORDS, total: MAX_RECORDS },
      exportedAt,
    ),
  );
  let size = overhead;

  const flush = () => {
    parts.push(current);
    current = { cards: [], images: [], preferences: data.preferences };
    used = new Set();
    size = overhead;
  };
  for (const card of data.cards) {
    const image = card.imageId ? imagesById.get(card.imageId) : undefined;
    if (card.imageId && !image) throw new Error('Missing image');
    const cardSize = byteLength(JSON.stringify(card)) + 1;
    const imageSize = image ? byteLength(JSON.stringify(image)) + 1 : 0;
    const addSize = cardSize + (image && !used.has(image.id) ? imageSize : 0);
    if (current.cards.length >= MAX_RECORDS || size + addSize > maxBytes) {
      if (!current.cards.length && !current.images.length)
        throw new Error('Backup record is too large');
      flush();
    }
    if (
      size + cardSize + (image && !used.has(image.id) ? imageSize : 0) >
      maxBytes
    )
      throw new Error('Backup record is too large');
    current.cards.push(card);
    size += cardSize;
    if (image && !used.has(image.id)) {
      current.images.push(image);
      used.add(image.id);
      allReferenced.add(image.id);
      size += imageSize;
    }
  }
  // Also preserve images left unreferenced by an older database version.
  for (const image of data.images) {
    if (allReferenced.has(image.id)) continue;
    const imageSize = byteLength(JSON.stringify(image)) + 1;
    if (current.images.length >= MAX_RECORDS || size + imageSize > maxBytes) {
      if (!current.cards.length && !current.images.length)
        throw new Error('Backup image is too large');
      flush();
    }
    if (size + imageSize > maxBytes)
      throw new Error('Backup image is too large');
    current.images.push(image);
    size += imageSize;
  }
  if (current.cards.length || current.images.length || !parts.length) flush();
  if (parts.length > MAX_RECORDS) throw new Error('Too many backup parts');
  const result = parts.map((part, index) =>
    makeBackup(
      part,
      parts.length > 1
        ? { group, index: index + 1, total: parts.length }
        : undefined,
      exportedAt,
    ),
  );
  if (result.some((text) => byteLength(text) > maxBytes))
    throw new Error('Backup part is too large');
  return result;
}

export function prepareBackup(
  data: WalletData,
  stale = false,
): PreparedBackup[] {
  // Recovery must remain possible when an older release left a broken image
  // reference. Keep every barcode and explicitly report omitted image data.
  const images = data.images.filter((image) => isSafeImage(image.data));
  const imageIds = new Set(images.map((image) => image.id));
  const cards = data.cards.map((card) =>
    card.imageId && !imageIds.has(card.imageId)
      ? { ...card, imageId: undefined }
      : card,
  );
  const omittedImages =
    images.length !== data.images.length ||
    cards.some((card, index) => card.imageId !== data.cards[index].imageId);
  const parts = makeBackupParts({ ...data, cards, images });
  const date = new Date().toISOString().slice(0, 10);
  const files: PreparedBackup[] = [];
  try {
    for (const [index, text] of parts.entries()) {
      files.push({
        url: URL.createObjectURL(
          new Blob([text], { type: 'application/json' }),
        ),
        omittedImages,
        stale,
        filename: `fidelio-${date}${parts.length > 1 ? `-part-${index + 1}-of-${parts.length}` : ''}.json`,
      });
    }
    return files;
  } catch (failure) {
    files.forEach((file) => URL.revokeObjectURL(file.url));
    throw failure;
  }
}
