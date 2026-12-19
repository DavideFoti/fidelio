import Dexie, { type Table } from 'dexie';
import type { Card, MerchantImage } from '../../domain/models/card';
import type { Preferences } from '../../domain/models/preferences';

export class WalletDatabase extends Dexie {
  cards!: Table<Card, string>;
  images!: Table<MerchantImage, string>;
  preferences!: Table<{ id: 'preferences'; value: Preferences }, string>;
  config!: Table<{ key: string; value: string }, string>;
  constructor(name = 'fidelio-wallet') {
    super(name);
    this.version(1).stores({
      cards: 'id,name,createdAt,favorite',
      images: 'id',
      preferences: 'id',
      config: 'key',
    });
    this.version(2)
      .stores({ cards: 'id,name,createdAt,lastUsedAt,favorite' })
      .upgrade((transaction) =>
        transaction
          .table('cards')
          .toCollection()
          .modify((card: Card) => {
            if (card.lastUsedAt === undefined) card.lastUsedAt = null;
            if (card.notes === undefined) card.notes = '';
          }),
      );
  }
}
export const db = new WalletDatabase();
