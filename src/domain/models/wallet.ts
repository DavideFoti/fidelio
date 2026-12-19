import type { Card } from './card';
import type { Sort } from './preferences';
export function filterCards(
  cards: Card[],
  query: string,
  sort: Sort,
  language = 'en',
): Card[] {
  const term = query.trim().toLocaleLowerCase(language);
  return cards
    .filter((card) =>
      [card.name, card.barcode, card.notes].some((value) =>
        value.toLocaleLowerCase(language).includes(term),
      ),
    )
    .sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name, language);
      if (sort === 'created') return b.createdAt.localeCompare(a.createdAt);
      return (
        (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? '') ||
        b.createdAt.localeCompare(a.createdAt)
      );
    });
}
