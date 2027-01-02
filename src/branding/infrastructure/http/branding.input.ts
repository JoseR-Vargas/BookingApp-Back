import { z } from 'zod';
import { SaveHeroImageCommand } from '../../application/use-cases/save-hero-image.use-case';
import { SaveLogoCommand } from '../../application/use-cases/save-logo.use-case';
import { BrandingDraft } from '../../domain/branding.rules';
import { HOME_CARD_COUNT, HomeTextsDraft } from '../../domain/home-texts.rules';
import {
  BRANDING_MESSAGES,
  InvalidBrandingError,
  InvalidHeroImageError,
  InvalidLogoError,
} from '../../domain/branding.errors';
import { MAX_IMAGE_BYTES } from '../../domain/image.rules';

/**
 * Input DTOs of the admin branding endpoints (the project does not use
 * class-validator). They check the SHAPE of the body and the size of the
 * upload, then hand untrusted values to the use cases, which apply the
 * business rules. Failures are domain errors with Spanish, user-facing messages.
 */

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Upper bound of the base64 length of a MAX_IMAGE_BYTES file. */
const MAX_BASE64_LENGTH = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;

const DATA_URL =
  /^data:([^;,]+);base64,((?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?)$/;

/** Body of `PUT /admin/branding`: `{ businessName, colors }`. */
export function parseBrandingInput(body: unknown): BrandingDraft {
  if (!isObject(body)) {
    throw new InvalidBrandingError(BRANDING_MESSAGES.invalidBody);
  }
  return {
    businessName: body.businessName,
    colors: isObject(body.colors) ? body.colors : {},
  };
}

const homeText = z.string().nullish();

const homeTextsSchema = z.object({
  heroEyebrow: homeText,
  heroTitle: homeText,
  heroSubtitle: homeText,
  reserveButton: homeText,
  servicesTitle: homeText,
  servicesSubtitle: homeText,
  cards: z
    .array(z.object({ title: homeText, text: homeText }))
    .max(HOME_CARD_COUNT)
    .nullish(),
  servicesButton: homeText,
  footerTagline: homeText,
});

/** Body of `PUT /admin/branding/home-texts`: all the texts; lengths are a domain rule. */
export function parseHomeTextsInput(body: unknown): HomeTextsDraft {
  const parsed = homeTextsSchema.safeParse(body);
  if (!parsed.success) {
    throw new InvalidBrandingError(BRANDING_MESSAGES.invalidHomeTexts);
  }
  return parsed.data;
}

/**
 * Decodes `data:<type>;base64,...`, or answers null when it is not one or is
 * oversized (refused before decoding). Whether the type and bytes are an
 * acceptable image is a domain rule.
 */
function decodeDataUrl(
  dataUrl: unknown,
): { mimeType: string; data: Buffer } | null {
  if (typeof dataUrl !== 'string') return null;
  const base64Start = dataUrl.indexOf(',') + 1;
  if (base64Start === 0 || dataUrl.length - base64Start > MAX_BASE64_LENGTH) {
    return null;
  }
  const match = DATA_URL.exec(dataUrl);
  if (!match || match[2] === '') return null;
  return { mimeType: match[1], data: Buffer.from(match[2], 'base64') };
}

/** Body of `PUT /admin/branding/logo`: `{ dataUrl: 'data:image/png;base64,...' }`. */
export function parseLogoInput(body: unknown): SaveLogoCommand {
  const image = decodeDataUrl(isObject(body) ? body.dataUrl : undefined);
  if (!image) throw new InvalidLogoError();
  return image;
}

/** Body of `PUT /admin/branding/hero-image`: `{ dataUrl?, focus, intensity }`. */
export function parseHeroImageInput(body: unknown): SaveHeroImageCommand {
  const { dataUrl, focus, intensity } = isObject(body) ? body : {};
  const settings = { focus, intensity };
  if (dataUrl === undefined) return { settings };
  const file = decodeDataUrl(dataUrl);
  if (!file) throw new InvalidHeroImageError();
  return { settings, file };
}
