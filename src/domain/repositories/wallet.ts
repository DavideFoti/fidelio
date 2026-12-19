import { liveQuery } from 'dexie';
import type { Card, MerchantImage } from '../models/card';
import type { Preferences } from '../models/preferences';
import {
  normalizePreferences,
  normalizeStoredCard,
  parseCard,
  parseImage,
  parsePreferences,
} from '../models/records';
import { createId } from '../../utils/id';
import { db, type WalletDatabase } from '../../infrastructure/database/db';

export interface WalletData {
  cards: Card[];
  images: MerchantImage[];
  preferences: Preferences;
}
export interface WalletSnapshot extends WalletData {
  revision: string;
}

export class WalletConflictError extends Error {
  constructor() {
    super('Wallet changed in another operation');
    this.name = 'WalletConflictError';
  }
}

function sameCard(a: Card, b: Card): boolean {
  a = normalizeStoredCard(a);
  b = normalizeStoredCard(b);
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.color === b.color &&
    a.barcode === b.barcode &&
    a.format === b.format &&
    a.favorite === b.favorite &&
    a.notes === b.notes &&
    a.createdAt === b.createdAt &&
    a.imageId === b.imageId
  );
}

export class WalletRepository {
  constructor(private database: WalletDatabase = db) {}

  async recordLaunch(version: string): Promise<void> {
    await this.database.config.put({
      key: 'lastOpenedVersion',
      value: version,
    });
  }

  async revision(): Promise<string> {
    return (await this.database.config.get('walletRevision'))?.value ?? '';
  }

  private async advanceRevision(): Promise<void> {
    await this.database.config.put({
      key: 'walletRevision',
      value: createId(),
    });
  }

  observeChanges(
    next: () => void,
    error: (error: unknown) => void,
  ): () => void {
    const subscription = liveQuery(() => this.load()).subscribe({
      next,
      error,
    });
    return () => subscription.unsubscribe();
  }

  onBlocked(callback: () => void): () => void {
    this.database.on('blocked', callback);
    return () => this.database.on('blocked').unsubscribe(callback);
  }

  onVersionChange(callback: () => void): () => void {
    this.database.on('versionchange', callback);
    return () => this.database.on('versionchange').unsubscribe(callback);
  }

  async load(): Promise<WalletSnapshot> {
    const { cards, images, preferences, config } = this.database;
    return this.database.transaction(
      'r',
      cards,
      images,
      preferences,
      config,
      async () => ({
        cards: (await cards.toArray()).map(normalizeStoredCard),
        images: await images.toArray(),
        preferences: normalizePreferences(
          (await preferences.get('preferences'))?.value,
        ),
        revision: await this.revision(),
      }),
    );
  }

  async save(
    card: Card,
    image?: MerchantImage,
    expected?: Card,
  ): Promise<void> {
    card = parseCard(card);
    if (image) image = parseImage(image);
    const { cards, images, config } = this.database;
    await this.database.transaction('rw', cards, images, config, async () => {
      const previous = await cards.get(card.id);
      if (expected ? !previous || !sameCard(previous, expected) : !!previous) {
        throw new WalletConflictError();
      }
      if (image) {
        if (image.id !== card.imageId)
          throw new Error('Card image does not match');
        const existing = await images.get(image.id);
        if (existing && existing.data !== image.data)
          throw new WalletConflictError();
        await images.put({ ...image });
      }
      if (card.imageId && !(await images.get(card.imageId))) {
        throw new Error('Card image is missing');
      }
      await cards.put(
        previous
          ? {
              ...card,
              createdAt: previous.createdAt,
              lastUsedAt: previous.lastUsedAt ?? null,
            }
          : { ...card },
      );
      if (previous?.imageId && previous.imageId !== card.imageId)
        await this.removeUnusedImage(previous.imageId);
      await this.advanceRevision();
    });
  }

  async patch(
    id: string,
    changes: Partial<Pick<Card, 'favorite' | 'lastUsedAt'>>,
  ): Promise<void> {
    const { cards, config } = this.database;
    await this.database.transaction('rw', cards, config, async () => {
      const current = await cards.get(id);
      if (!current) throw new WalletConflictError();
      const lastUsedAt =
        changes.lastUsedAt &&
        (!current.lastUsedAt || changes.lastUsedAt > current.lastUsedAt)
          ? changes.lastUsedAt
          : (current.lastUsedAt ?? null);
      await cards.update(id, { ...changes, lastUsedAt });
      await this.advanceRevision();
    });
  }

  async toggleFavorite(id: string): Promise<void> {
    const { cards, config } = this.database;
    await this.database.transaction('rw', cards, config, async () => {
      const card = await cards.get(id);
      if (!card) throw new WalletConflictError();
      await cards.update(id, { favorite: !card.favorite });
      await this.advanceRevision();
    });
  }

  private async removeUnusedImage(id: string): Promise<void> {
    if (
      !(await this.database.cards.filter((card) => card.imageId === id).count())
    ) {
      await this.database.images.delete(id);
    }
  }

  async remove(id: string, expected: Card): Promise<void> {
    const { cards, images, config } = this.database;
    await this.database.transaction('rw', cards, images, config, async () => {
      const card = await cards.get(id);
      if (!card || !sameCard(card, expected)) throw new WalletConflictError();
      await cards.delete(id);
      if (card.imageId) await this.removeUnusedImage(card.imageId);
      await this.advanceRevision();
    });
  }

  async setPreferences(changes: Partial<Preferences>): Promise<void> {
    const { preferences, config } = this.database;
    await this.database.transaction('rw', preferences, config, async () => {
      const previous = normalizePreferences(
        (await preferences.get('preferences'))?.value,
      );
      await preferences.put({
        id: 'preferences',
        value: parsePreferences({ ...previous, ...changes }),
      });
      await this.advanceRevision();
    });
  }

  private async assertUnchanged(expected?: WalletSnapshot): Promise<void> {
    if (!expected || expected.revision !== (await this.revision()))
      throw new WalletConflictError();
    const [cards, images, storedPreferences] = await Promise.all([
      this.database.cards.toArray(),
      this.database.images.toArray(),
      this.database.preferences.get('preferences'),
    ]);
    const preferences = normalizePreferences(storedPreferences?.value);
    // Compare records as well as the revision to detect writes from older releases.
    if (
      cards.length !== expected.cards.length ||
      images.length !== expected.images.length ||
      cards.some(
        (card, index) =>
          !sameCard(card, expected.cards[index]) ||
          (card.lastUsedAt ?? null) !== expected.cards[index].lastUsedAt,
      ) ||
      images.some(
        (image, index) =>
          image.id !== expected.images[index].id ||
          image.data !== expected.images[index].data,
      ) ||
      JSON.stringify(preferences) !== JSON.stringify(expected.preferences)
    ) {
      throw new WalletConflictError();
    }
  }

  async restore(
    data: WalletData,
    replace: boolean,
    expected?: WalletSnapshot,
  ): Promise<void> {
    if (replace && 'part' in data && data.part)
      throw new Error('backupMissingParts');
    data = {
      cards: data.cards.map((card) => parseCard(card, true)),
      images: data.images.map(parseImage),
      preferences: parsePreferences(data.preferences),
    };
    const { cards, images, preferences, config } = this.database;
    const sourceImages = new Map(data.images.map((image) => [image.id, image]));
    if (
      sourceImages.size !== data.images.length ||
      new Set(data.cards.map((card) => card.id)).size !== data.cards.length ||
      data.cards.some((card) => card.imageId && !sourceImages.has(card.imageId))
    ) {
      throw new Error('Invalid backup references');
    }
    await this.database.transaction(
      'rw',
      cards,
      images,
      preferences,
      config,
      async () => {
        if (replace) {
          await this.assertUnchanged(expected);
          await cards.clear();
          await images.clear();
        }
        const imageIds = new Map<string, string>();
        if (replace) {
          for (const image of data.images) {
            await images.put({ ...image });
            imageIds.set(image.id, image.id);
          }
        }
        for (const card of data.cards) {
          if (!replace && (await cards.get(card.id))) continue;
          let imageId: string | undefined;
          if (card.imageId) {
            imageId = imageIds.get(card.imageId);
            if (!imageId) {
              const image = sourceImages.get(card.imageId)!;
              const existing = await images.get(image.id);
              imageId =
                existing && existing.data !== image.data
                  ? createId()
                  : image.id;
              imageIds.set(image.id, imageId);
              await images.put({ ...image, id: imageId });
            }
          }
          await cards.put({ ...card, imageId });
        }
        if (replace)
          await preferences.put({
            id: 'preferences',
            value: { ...data.preferences },
          });
        await this.advanceRevision();
      },
    );
  }

  async clear(expected: WalletSnapshot): Promise<void> {
    const { cards, images, preferences, config } = this.database;
    await this.database.transaction(
      'rw',
      cards,
      images,
      preferences,
      config,
      async () => {
        await this.assertUnchanged(expected);
        await cards.clear();
        await images.clear();
        await preferences.clear();
        await config.clear();
        await this.advanceRevision();
      },
    );
  }
}
export const repository = new WalletRepository();
