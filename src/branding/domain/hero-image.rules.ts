import { Result, err, ok } from '../../shared/domain/result';
import { HERO_INTENSITIES, HeroImageSettings } from './branding';
import { BRANDING_MESSAGES, InvalidHeroImageError } from './branding.errors';
import { AcceptedImage, acceptedImage } from './image.rules';

/** Pure rules of the hero photo (spec 61): no framework, no I/O. */

/** The settings as the admin sent them: any value may be missing or of any type. */
export interface HeroSettingsDraft {
  focus?: unknown;
  intensity?: unknown;
}

const isPercentage = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 100;

export function validateHeroSettings(
  draft: HeroSettingsDraft,
): Result<HeroImageSettings, InvalidHeroImageError> {
  const { x, y } = (draft.focus ?? {}) as { x?: unknown; y?: unknown };
  const intensity = HERO_INTENSITIES.find((level) => level === draft.intensity);
  if (!isPercentage(x) || !isPercentage(y) || !intensity) {
    return err(
      new InvalidHeroImageError(BRANDING_MESSAGES.invalidHeroSettings),
    );
  }
  return ok({ focus: { x, y }, intensity });
}

export function validateHeroFile(
  mimeType: string,
  data: Buffer,
): Result<AcceptedImage, InvalidHeroImageError> {
  const image = acceptedImage(mimeType, data);
  return image ? ok(image) : err(new InvalidHeroImageError());
}
