import { Country, Currency } from '../../../shared/domain/country';
import {
  BrandColors,
  Branding,
  HeroImageSettings,
  HomeTexts,
} from '../../domain/branding';

export const LOGO_PATH = '/api/branding/logo';
export const HERO_IMAGE_PATH = '/api/branding/hero-image';

/** Public view of the branding; the logo is only referenced by URL. */
export interface PublicBranding {
  businessName: string | null;
  colors: BrandColors;
  logoUrl: string | null;
  /** Only the texts the admin wrote (spec 53). */
  homeTexts: HomeTexts;
  /** The photo behind the header, or null (spec 61). */
  heroImage: (HeroImageSettings & { url: string }) | null;
}

/** `GET /api/branding`: the branding and where the business charges (spec 60). */
export type PublicBusiness = PublicBranding & {
  country: Country;
  currency: Currency;
};

/** Domain branding -> API answer. `?v=` changes with every new logo, so caches never serve a stale one. */
export function toPublicBranding(branding: Branding): PublicBranding {
  return {
    businessName: branding.businessName,
    colors: branding.colors,
    logoUrl: branding.logo
      ? `${LOGO_PATH}?v=${branding.logo.updatedAt.getTime()}`
      : null,
    homeTexts: branding.homeTexts,
    heroImage: branding.heroImage
      ? {
          url: `${HERO_IMAGE_PATH}?v=${branding.heroImage.updatedAt.getTime()}`,
          focus: branding.heroImage.focus,
          intensity: branding.heroImage.intensity,
        }
      : null,
  };
}
