export type Language = 'en' | 'it';
export type Theme = 'auto' | 'light' | 'dark';
export type Layout = 'grid' | 'list';
export type Sort = 'name' | 'created' | 'used';
export interface Preferences {
  theme: Theme;
  layout: Layout;
  sort: Sort;
  language: Language;
}
export function defaults(
  language = typeof navigator === 'undefined' ? 'en' : navigator.language,
): Preferences {
  return {
    theme: 'auto',
    layout: 'grid',
    sort: 'used',
    language: language.toLowerCase().startsWith('it') ? 'it' : 'en',
  };
}
