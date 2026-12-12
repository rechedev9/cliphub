import counts from './studio-counts.json' with { type: 'json' };

export const languages = { es: 'Español', en: 'English', ru: 'Русский', pt: 'Português' } as const;
export type Language = keyof typeof languages;

export function parseLanguage(value: unknown): Language {
  return value === 'en' || value === 'ru' || value === 'pt' ? value : 'es';
}

export function studioLanguage(): Language {
  if (process.env.NEXT_PUBLIC_CLIPHUB_EDITION === 'web') return 'es';
  return parseLanguage(typeof document === 'undefined' ? process.env.CLIPHUB_LANGUAGE : document.documentElement.lang);
}

const language = studioLanguage();
export function studioText(es: string, en: string, ru: string, pt: string, ...values: unknown[]): string {
  const pattern = { es, en, ru, pt }[language];
  return values.length ? pattern.replace(/\{(\d+)\}/g, (_, i: string) => String(values[Number(i)])) : pattern;
}

const russian = new Intl.PluralRules('ru');
export function studioCount(count: number, noun: keyof typeof counts, locale: Language = language): string {
  const [plural, en, enMany, ru, ruFew, ruMany, pt, ptMany] = counts[noun];
  if (locale === 'en') return count === 1 ? en : enMany;
  if (locale === 'pt') return count === 1 ? pt : ptMany;
  if (locale === 'ru') {
    const form = russian.select(count);
    if (form === 'one') return ru;
    return form === 'few' ? ruFew : ruMany;
  }
  return count === 1 ? noun : plural;
}
