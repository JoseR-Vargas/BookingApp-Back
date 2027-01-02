/** The countries whose businesses the platform accepts (spec 60). */
export const COUNTRIES = ['UY', 'AR'] as const;
export type Country = (typeof COUNTRIES)[number];

export type Currency = 'UYU' | 'ARS';

/** The country of a business that names none: the ones created before spec 60. */
export const DEFAULT_COUNTRY: Country = 'UY';

const CURRENCY_OF: Record<Country, Currency> = { UY: 'UYU', AR: 'ARS' };

/** The currency a business charges in. It is never stored nor chosen apart. */
export const currencyOf = (country: Country): Currency => CURRENCY_OF[country];

export const isCountry = (value: unknown): value is Country =>
  typeof value === 'string' && (COUNTRIES as readonly string[]).includes(value);
