import { Result, err, ok } from '../../shared/domain/result';
import { HomeCardText, HomeTexts } from './branding';
import { BRANDING_MESSAGES, InvalidBrandingError } from './branding.errors';

/** Pure rules of the home texts (spec 53): no framework, no I/O. */

/** The home always has three cards; only their texts change. */
export const HOME_CARD_COUNT = 3;

type TextField = Exclude<keyof HomeTexts, 'cards'>;
type Draft<T> = { [K in keyof T]?: string | null };

/** The texts as the admin sent them: untrimmed, any of them empty or missing. */
export type HomeTextsDraft = Draft<Pick<HomeTexts, TextField>> & {
  cards?: Draft<HomeCardText>[] | null;
};

const FIELDS: [field: TextField, label: string, max: number][] = [
  ['heroEyebrow', 'Etiqueta', 40],
  ['heroTitle', 'Título', 60],
  ['heroSubtitle', 'Bajada', 200],
  ['reserveButton', 'Botón de la cabecera', 30],
  ['servicesTitle', 'Título de la sección', 60],
  ['servicesSubtitle', 'Bajada de la sección', 120],
  ['servicesButton', 'Botón de la sección', 30],
  ['footerTagline', 'Lema del pie', 80],
];

const CARD_FIELDS: [field: keyof HomeCardText, label: string, max: number][] = [
  ['title', 'Título de la tarjeta', 40],
  ['text', 'Texto de la tarjeta', 160],
];

/** Line breaks included, also U+2028 and U+2029: every text is a single line. */
const CONTROL_CHARACTER = /[\p{Cc}\p{Zl}\p{Zp}]/u;

/** The trimmed text, or null when it is empty. */
function text(
  value: string | null | undefined,
  label: string,
  max: number,
): Result<string | null, InvalidBrandingError> {
  const trimmed = (value ?? '').trim();
  if (trimmed.length > max) {
    return err(
      new InvalidBrandingError(BRANDING_MESSAGES.homeTextTooLong(label, max)),
    );
  }
  if (CONTROL_CHARACTER.test(trimmed)) {
    return err(
      new InvalidBrandingError(
        BRANDING_MESSAGES.homeTextControlCharacter(label),
      ),
    );
  }
  return ok(trimmed === '' ? null : trimmed);
}

/** Trims every text and leaves out the empty ones, or answers the first broken rule. */
export function validateHomeTexts(
  draft: HomeTextsDraft,
): Result<HomeTexts, InvalidBrandingError> {
  const texts: HomeTexts = {};
  for (const [field, label, max] of FIELDS) {
    const checked = text(draft[field], label, max);
    if (!checked.ok) return checked;
    if (checked.value !== null) texts[field] = checked.value;
  }

  const cards: HomeCardText[] = [];
  for (let i = 0; i < HOME_CARD_COUNT; i++) {
    const card: HomeCardText = {};
    for (const [field, label, max] of CARD_FIELDS) {
      const checked = text(draft.cards?.[i]?.[field], `${label} ${i + 1}`, max);
      if (!checked.ok) return checked;
      if (checked.value !== null) card[field] = checked.value;
    }
    cards.push(card);
  }
  if (cards.some((card) => Object.keys(card).length > 0)) texts.cards = cards;
  return ok(texts);
}

/** A copy that shares nothing with the original. */
export const copyHomeTexts = (texts: HomeTexts): HomeTexts => ({
  ...texts,
  ...(texts.cards && { cards: texts.cards.map((card) => ({ ...card })) }),
});
