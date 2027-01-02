import { Branding, HeroImageFile } from '../../domain/branding';

/** Reads the saved branding. */
export interface BrandingReader {
  /** The saved branding, or null when nothing has been saved yet. */
  find(): Promise<Branding | null>;
  /** The hero photo with its bytes, which `find` never loads; null when there is none. */
  findHeroImage(): Promise<HeroImageFile | null>;
}

export const BRANDING_READER = Symbol('BRANDING_READER');
