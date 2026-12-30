/**
 * The two apps a business can be installed as on a phone (spec 50): the app of its clients, which opens its
 * public page to book, and the app of its panel (spec 37), for the owner and the staff.
 */
export const APP_KINDS = ['client', 'panel'] as const;

export type AppKind = (typeof APP_KINDS)[number];
