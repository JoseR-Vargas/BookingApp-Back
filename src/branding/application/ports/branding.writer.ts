import {
  BrandLogo,
  Branding,
  BrandingContent,
  HeroImageFile,
  HeroImageSettings,
  HomeTexts,
} from '../../domain/branding';

/**
 * Writes the single branding. Every operation creates it when missing and
 * answers the branding as saved. A new branding starts from the defaults for
 * the part the operation does not set, and without logo.
 */
export interface BrandingWriter {
  /** Replaces name and colors; an existing logo is kept. */
  saveBranding(content: BrandingContent): Promise<Branding>;
  /** Replaces the logo; name and colors are kept. */
  saveLogo(logo: BrandLogo): Promise<Branding>;
  /** Removes the logo; name and colors are kept. */
  deleteLogo(): Promise<Branding>;
  /** Replaces all the home texts; the rest is kept. */
  saveHomeTexts(homeTexts: HomeTexts): Promise<Branding>;
  /** Replaces the hero photo and its settings; the rest is kept. */
  saveHeroImage(image: HeroImageFile): Promise<Branding>;
  /**
   * Replaces the settings of the saved hero photo; its file and date are kept.
   * The exception to the rule above: without a photo it saves nothing and answers null.
   */
  saveHeroSettings(settings: HeroImageSettings): Promise<Branding | null>;
  /** Removes the hero photo; the rest is kept. */
  deleteHeroImage(): Promise<Branding>;
}

export const BRANDING_WRITER = Symbol('BRANDING_WRITER');
