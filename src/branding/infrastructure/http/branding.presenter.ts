import { Country, Currency } from '../../../shared/domain/country';
import { BrandColors, Branding, HomeTexts } from '../../domain/branding';

export const LOGO_PATH = '/api/branding/logo';

/** Public view of the branding; the logo is only referenced by URL. */
export interface PublicBranding {
  businessName: string | null;
  colors: BrandColors;
  logoUrl: string | null;
  /** Only the texts the admin wrote (spec 53). */
  homeTexts: HomeTexts;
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
  };
}
