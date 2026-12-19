import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Card } from '../../src/domain/models/card';
import { defaults } from '../../src/domain/models/preferences';
import { filterCards } from '../../src/domain/models/wallet';
import { WalletRepository } from '../../src/domain/repositories/wallet';
import { WalletDatabase } from '../../src/infrastructure/database/db';
import { makeBackup, parseBackup } from '../../src/features/backup/backup';

const sample = (changes: Partial<Card> = {}): Card => ({
  id: 'card-1',
  name: 'Coop',
  color: '#155647',
  barcode: '000123',
  format: 'CODE128',
  favorite: false,
  notes: '',
  createdAt: '2026-01-01T10:00:00.000Z',
  lastUsedAt: null,
  ...changes,
});
let db: WalletDatabase;
let repo: WalletRepository;
beforeEach(() => {
  db = new WalletDatabase(`test-${crypto.randomUUID()}`);
  repo = new WalletRepository(db);
});
afterEach(async () => {
  await db.delete();
});

describe('wallet repository', () => {
  it('creates, edits, favorites, persists and deletes cards with leading zeroes', async () => {
    expect((await repo.load()).cards).toEqual([]);
    await repo.save(sample());
    await repo.save(
      sample({ name: 'Updated', notes: 'notes' }),
      undefined,
      sample(),
    );
    await repo.patch('card-1', {
      favorite: true,
      lastUsedAt: '2026-02-01T10:00:00.000Z',
    });
    await repo.setPreferences({ ...defaults('en'), layout: 'list' });
    db.close();
    await db.open();
    const data = await repo.load();
    expect(data.cards[0]).toMatchObject({
      name: 'Updated',
      barcode: '000123',
      favorite: true,
      notes: 'notes',
      lastUsedAt: '2026-02-01T10:00:00.000Z',
    });
    expect(data.preferences.layout).toBe('list');
    await repo.remove('card-1', data.cards[0]);
    expect((await repo.load()).cards).toEqual([]);
  });
  it('migrates schema v1 without losing existing cards', async () => {
    const old = new Dexie(db.name);
    old.version(1).stores({
      cards: 'id,name,createdAt,favorite',
      images: 'id',
      preferences: 'id',
      config: 'key',
    });
    const legacy: Partial<Card> = sample();
    delete legacy.lastUsedAt;
    await old.table('cards').put(legacy);
    old.close();
    expect((await repo.load()).cards[0]).toEqual(sample());
    expect(db.verno).toBe(2);
  });
  it('exports, merges without overwriting duplicate IDs, replaces and clears', async () => {
    await repo.save(sample());
    const backup = makeBackup({
      cards: [
        sample({ id: 'new-card', name: 'IKEA' }),
        sample({ name: 'Duplicate' }),
      ],
      images: [],
      preferences: { ...defaults('it'), theme: 'dark' },
    });
    const parsed = parseBackup(backup);
    await repo.restore(parsed, false);
    expect((await repo.load()).cards.map((card) => card.name).sort()).toEqual([
      'Coop',
      'IKEA',
    ]);
    await repo.restore(parsed, true, await repo.load());
    expect((await repo.load()).preferences).toMatchObject({
      theme: 'dark',
      language: 'it',
    });
    expect((await repo.load()).cards.map((card) => card.name).sort()).toEqual([
      'Duplicate',
      'IKEA',
    ]);
    await repo.clear(await repo.load());
    expect((await repo.load()).cards).toEqual([]);
  });
  it('rejects invalid and corrupted backups before mutation', async () => {
    await repo.save(sample());
    expect(() => parseBackup('{')).toThrow();
    for (const card of [
      sample({ color: 'red' }),
      sample({ barcode: 'abc', format: 'EAN_13' }),
      sample({ imageId: 'missing' }),
      sample({ createdAt: 'yesterday' }),
    ]) {
      expect(() =>
        parseBackup(
          makeBackup({
            cards: [card],
            images: [],
            preferences: defaults('en'),
          }),
        ),
      ).toThrow();
    }
    expect(() =>
      parseBackup(
        makeBackup({
          cards: [sample(), sample()],
          images: [],
          preferences: defaults('en'),
        }),
      ),
    ).toThrow();
    expect(() =>
      parseBackup(
        makeBackup({
          cards: [],
          images: [{ id: 'a', data: 'data:image/svg+xml;base64,abc=' }],
          preferences: defaults('en'),
        }),
      ),
    ).toThrow();
    expect((await repo.load()).cards).toEqual([sample()]);
  });
});

describe('wallet lookup', () => {
  const cards = [
    sample({
      name: 'Zeta',
      barcode: '000123',
      lastUsedAt: '2026-02-01T10:00:00.000Z',
    }),
    sample({
      id: 'b',
      name: 'Alpha',
      barcode: '987654',
      createdAt: '2026-01-02T10:00:00.000Z',
      notes: 'Rewards',
    }),
  ];
  it('filters by merchant, exact leading-zero value, and notes', () => {
    expect(filterCards(cards, ' zeTA ', 'name')).toEqual([cards[0]]);
    expect(filterCards(cards, '0001', 'name')).toEqual([cards[0]]);
    expect(filterCards(cards, 'rewards', 'name')).toEqual([cards[1]]);
  });
  it('sorts by name, creation, and usage', () => {
    expect(filterCards(cards, '', 'name')).toEqual([cards[1], cards[0]]);
    expect(filterCards(cards, '', 'created')).toEqual([cards[1], cards[0]]);
    expect(filterCards(cards, '', 'used')).toEqual(cards);
  });
});
