import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Card } from '../../src/domain/models/card';
import { defaults } from '../../src/domain/models/preferences';
import {
  WalletConflictError,
  WalletRepository,
} from '../../src/domain/repositories/wallet';
import { WalletDatabase } from '../../src/infrastructure/database/db';
import {
  makeBackup,
  makeBackupParts,
  combineBackups,
  parseBackup,
  prepareBackup,
} from '../../src/features/backup/backup';
import { checkImageFile, isSafeImage, readText } from '../../src/utils/images';

const card = (changes: Partial<Card> = {}): Card => ({
  id: 'one',
  name: 'Merchant',
  color: '#155647',
  barcode: '000123',
  format: 'CODE128',
  favorite: false,
  notes: '',
  createdAt: '2026-01-01T10:00:00.000Z',
  lastUsedAt: null,
  ...changes,
});
const image = {
  id: 'image-one',
  data:
    'data:image/png;base64,' +
    readFileSync('public/icons/icon-192.png').toString('base64'),
};
const alternateImage = {
  ...image,
  data:
    'data:image/png;base64,' +
    readFileSync('public/icons/apple-touch-icon.png').toString('base64'),
};
let database: WalletDatabase;
let repo: WalletRepository;
let secondDatabase: WalletDatabase;
let secondRepo: WalletRepository;

beforeEach(() => {
  database = new WalletDatabase('reliability-' + crypto.randomUUID());
  secondDatabase = new WalletDatabase(database.name);
  repo = new WalletRepository(database);
  secondRepo = new WalletRepository(secondDatabase);
});
afterEach(async () => {
  secondDatabase.close();
  await database.delete();
});

describe('concurrent wallet writes', () => {
  it('rejects a stale edit and never recreates a concurrently deleted card', async () => {
    await repo.save(card());
    const initial = (await repo.load()).cards[0];
    await secondRepo.save(card({ notes: 'New note' }), undefined, initial);
    await expect(
      repo.save(card({ name: 'Old draft' }), undefined, initial),
    ).rejects.toBeInstanceOf(WalletConflictError);
    const latest = (await secondRepo.load()).cards[0];
    expect(latest.notes).toBe('New note');
    await secondRepo.remove(latest.id, latest);
    await expect(
      repo.save(card({ name: 'Deleted draft' }), undefined, latest),
    ).rejects.toBeInstanceOf(WalletConflictError);
    expect((await repo.load()).cards).toEqual([]);
  });

  it('rejects duplicate creation and stale deletion', async () => {
    await repo.save(card());
    await expect(repo.save(card({ name: 'Duplicate' }))).rejects.toBeInstanceOf(
      WalletConflictError,
    );
    const original = (await repo.load()).cards[0];
    await secondRepo.save(card({ notes: 'Other tab' }), undefined, original);
    await expect(repo.remove(original.id, original)).rejects.toBeInstanceOf(
      WalletConflictError,
    );
    expect((await repo.load()).cards[0].notes).toBe('Other tab');
  });

  it('retains the latest usage timestamp and other preference fields across connections', async () => {
    await repo.save(card());
    const initial = (await repo.load()).cards[0];
    await secondRepo.patch(initial.id, {
      lastUsedAt: '2026-04-02T00:00:00.000Z',
    });
    await repo.patch(initial.id, { lastUsedAt: '2026-04-01T00:00:00.000Z' });
    await repo.save(card({ notes: 'Edited' }), undefined, initial);
    await Promise.all([
      repo.setPreferences({ theme: 'dark' }),
      secondRepo.setPreferences({ layout: 'list' }),
    ]);
    await Promise.all([
      repo.toggleFavorite(initial.id),
      secondRepo.toggleFavorite(initial.id),
    ]);
    const snapshot = await repo.load();
    expect(snapshot.cards[0]).toMatchObject({
      notes: 'Edited',
      lastUsedAt: '2026-04-02T00:00:00.000Z',
      favorite: false,
    });
    expect(snapshot.preferences).toMatchObject({
      theme: 'dark',
      layout: 'list',
    });
  });

  it('guards replacement and delete-all against records added after confirmation, including legacy writes', async () => {
    await repo.save(card());
    const confirmed = await repo.load();
    // Simulates a previous release writing without a wallet revision.
    await secondDatabase.cards.put(card({ id: 'new', name: 'Newer card' }));
    await expect(repo.clear(confirmed)).rejects.toBeInstanceOf(
      WalletConflictError,
    );
    await expect(
      repo.restore(
        { cards: [], images: [], preferences: defaults('en') },
        true,
        confirmed,
      ),
    ).rejects.toBeInstanceOf(WalletConflictError);
    expect((await repo.load()).cards.map((entry) => entry.id).sort()).toEqual([
      'new',
      'one',
    ]);
  });

  it('reacts to another database connection modifying records and to legacy writers', async () => {
    const seen: string[][] = [];
    let stop = () => {};
    try {
      await new Promise<void>((resolve, reject) => {
        stop = repo.observeChanges(() => {
          void repo.load().then((snapshot) => {
            seen.push(snapshot.cards.map((entry) => entry.id));
            if (seen.some((ids) => ids.includes('other'))) resolve();
          }, reject);
        }, reject);
        void secondDatabase.cards.put(card({ id: 'other' })).catch(reject);
      });
      expect(seen.some((ids) => ids.includes('other'))).toBe(true);
    } finally {
      stop();
    }
  });

  it('preserves image references on collisions, shared-image deletion and failed writes', async () => {
    await repo.save(card({ imageId: image.id }), image);
    await repo.save(card({ id: 'shared', imageId: image.id }));
    await secondRepo.restore(
      {
        cards: [card({ id: 'imported', imageId: image.id })],
        images: [alternateImage],
        preferences: defaults('en'),
      },
      false,
    );
    const merged = await repo.load();
    const imported = merged.cards.find((entry) => entry.id === 'imported')!;
    expect(imported.imageId).not.toBe(image.id);
    expect(merged.images.find((entry) => entry.id === image.id)?.data).toBe(
      image.data,
    );
    expect(
      merged.images.find((entry) => entry.id === imported.imageId)?.data,
    ).toBe(alternateImage.data);
    await expect(
      repo.save(card({ id: 'bad', imageId: 'missing' }), {
        id: 'orphan',
        data: image.data,
      }),
    ).rejects.toThrow();
    expect(
      (await repo.load()).images.some((entry) => entry.id === 'orphan'),
    ).toBe(false);
    await repo.remove(
      'one',
      merged.cards.find((entry) => entry.id === 'one')!,
    );
    expect(
      (await repo.load()).images.some((entry) => entry.id === image.id),
    ).toBe(true);
    await repo.remove(
      'shared',
      merged.cards.find((entry) => entry.id === 'shared')!,
    );
    expect(
      (await repo.load()).images.some((entry) => entry.id === image.id),
    ).toBe(false);
  });

  it('rolls back a replacement if the database aborts after clearing existing records', async () => {
    await repo.save(card({ imageId: image.id }), image);
    const existing = await repo.load();
    const abort = () => {
      throw new Error('simulated quota failure');
    };
    database.cards.hook('creating', abort);
    try {
      await expect(
        repo.restore(
          {
            cards: [card({ id: 'new' })],
            images: [],
            preferences: { ...defaults('it'), theme: 'dark' },
          },
          true,
          existing,
        ),
      ).rejects.toThrow('simulated quota failure');
    } finally {
      database.cards.hook('creating').unsubscribe(abort);
    }
    expect(await repo.load()).toEqual(existing);
  });
});

describe('schema upgrade and backups', () => {
  it('rejects invalid UTF-8 instead of silently changing barcode values during import', async () => {
    const invalid = new Blob([new Uint8Array([0x22, 0xc3, 0x28, 0x22])]);
    await expect(readText(invalid)).rejects.toThrow();
  });

  it('exports recoverable cards with missing or corrupted images without changing stored records', async () => {
    await database.cards.bulkPut([
      card({ imageId: 'missing' }),
      card({ id: 'broken', imageId: 'corrupted', barcode: '000456' }),
    ]);
    await database.images.put({ id: 'corrupted', data: 'invalid' });
    const before = await repo.load();
    const [file] = prepareBackup(before, true);
    try {
      expect(file.omittedImages).toBe(true);
      expect(file.stale).toBe(true);
      const restored = parseBackup(await (await fetch(file.url)).text());
      expect(restored.cards.map((entry) => entry.barcode).sort()).toEqual([
        '000123',
        '000456',
      ]);
      expect(restored.cards.every((entry) => !entry.imageId)).toBe(true);
      expect(restored.images).toEqual([]);
      expect(await repo.load()).toEqual(before);
    } finally {
      URL.revokeObjectURL(file.url);
    }
  });

  it('preserves version-one images, cards, preferences and configuration during migration', async () => {
    const old = new Dexie(database.name);
    old.version(1).stores({
      cards: 'id,name,createdAt,favorite',
      images: 'id',
      preferences: 'id',
      config: 'key',
    });
    const legacy: Partial<Card> = card({ imageId: image.id });
    delete legacy.lastUsedAt;
    await old.transaction(
      'rw',
      old.table('cards'),
      old.table('images'),
      old.table('preferences'),
      old.table('config'),
      async () => {
        await old.table('cards').put(legacy);
        await old.table('images').put(image);
        await old.table('preferences').put({
          id: 'preferences',
          value: { ...defaults('it'), theme: 'dark' },
        });
        await old
          .table('config')
          .put({ key: 'lastOpenedVersion', value: 'old' });
      },
    );
    old.close();
    const migrated = await repo.load();
    expect(database.verno).toBe(2);
    expect(migrated.cards).toEqual([card({ imageId: image.id })]);
    expect(migrated.images).toEqual([image]);
    expect(migrated.preferences).toMatchObject({
      language: 'it',
      theme: 'dark',
    });
    expect(await database.config.get('lastOpenedVersion')).toEqual({
      key: 'lastOpenedVersion',
      value: 'old',
    });
  });

  it('splits an oversized backup into independently restorable files without losing shared images', async () => {
    const data = {
      cards: Array.from({ length: 5 }, (_, i) =>
        card({ id: 'number-' + i, notes: 'n'.repeat(200), imageId: image.id }),
      ),
      images: [image],
      preferences: { ...defaults('it'), theme: 'dark' as const },
    };
    // Small artificial cap simulates a large image collection without allocating 25 MiB.
    const cap =
      new TextEncoder().encode(makeBackup({ ...data, cards: [data.cards[0]] }))
        .length + 150;
    const parts = makeBackupParts(data, cap);
    expect(parts.length).toBeGreaterThan(1);
    const parsedParts = parts.map((text, index) => {
      expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(cap);
      const parsed = parseBackup(text);
      expect(parsed.part).toMatchObject({
        index: index + 1,
        total: parts.length,
      });
      return parsed;
    });
    await expect(
      repo.restore(parsedParts[0], true, await repo.load()),
    ).rejects.toThrow('backupMissingParts');
    expect(() => combineBackups([parsedParts[0], parsedParts[0]])).toThrow();
    const wrongGroup = {
      ...parsedParts[1],
      part: { ...parsedParts[1].part!, group: 'different' },
    };
    expect(() =>
      combineBackups([parsedParts[0], wrongGroup, ...parsedParts.slice(2)]),
    ).toThrow();
    const combined = combineBackups(parsedParts);
    await repo.restore(combined, true, await repo.load());
    const restored = await repo.load();
    expect(restored.cards.map((entry) => entry.id).sort()).toEqual(
      data.cards.map((entry) => entry.id).sort(),
    );
    expect(restored.images).toEqual([image]);
    expect(restored.preferences).toEqual(data.preferences);
  });

  it('rejects oversized image dimensions before invoking a browser image decoder and accepts empty MIME with a valid signature', async () => {
    const bytes = Buffer.from(image.data.split(',')[1], 'base64');
    await expect(checkImageFile(new File([bytes], 'image.png'))).resolves.toBe(
      'image/png',
    );
    bytes.writeUInt32BE(50000, 16);
    bytes.writeUInt32BE(50000, 20);
    await expect(
      checkImageFile(new File([bytes], 'oversized.png', { type: 'image/png' })),
    ).rejects.toThrow('imageInvalid');
    await expect(
      checkImageFile(
        new File([Buffer.from('not an image')], 'bad.png', {
          type: 'image/png',
        }),
      ),
    ).rejects.toThrow('imageInvalid');
  });

  it('retains the original historical QR value for recovery but refuses a new invalid card', async () => {
    const legacy = card({ barcode: '\ud800', format: 'QR_CODE' });
    await database.cards.put(legacy);
    const parsed = parseBackup(makeBackup(await repo.load()));
    expect(parsed.cards[0].barcode).toBe('\ud800');
    await repo.restore(parsed, true, await repo.load());
    expect((await repo.load()).cards[0].barcode).toBe('\ud800');
    await expect(repo.save({ ...legacy, id: 'new' })).rejects.toThrow();
  });

  it('rejects corrupted PNGs even when their magic bytes and IEND are present', () => {
    expect(isSafeImage(image.data)).toBe(true);
    const bytes = Buffer.from(image.data.split(',')[1], 'base64');
    bytes[40] ^= 0x80;
    const altered = 'data:image/png;base64,' + bytes.toString('base64');
    expect(isSafeImage(altered)).toBe(false);
    const malformed =
      'data:image/png;base64,' +
      Buffer.concat([bytes.subarray(0, 40), bytes.subarray(-12)]).toString(
        'base64',
      );
    expect(isSafeImage(malformed)).toBe(false);
    expect(() =>
      parseBackup(
        makeBackup({
          cards: [card({ imageId: image.id })],
          images: [{ id: image.id, data: altered }],
          preferences: defaults('en'),
        }),
      ),
    ).toThrow();
  });
});
