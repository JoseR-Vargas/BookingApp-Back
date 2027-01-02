export type ImageMimeType = 'image/png' | 'image/jpeg' | 'image/webp';

export interface BrandColors {
  /** '#rrggbb', lowercase. */
  accent: string;
  background: string;
  text: string;
  /** Null: the buttons follow the accent. */
  button: string | null;
}

export interface BrandLogo {
  mimeType: ImageMimeType;
  data: Buffer;
  updatedAt: Date;
}

/** How much of the hero photo shows through; only the front knows the opacities. */
export const HERO_INTENSITIES = ['soft', 'medium', 'strong'] as const;
export type HeroIntensity = (typeof HERO_INTENSITIES)[number];

export interface HeroImageSettings {
  /** The point of the photo that always shows: integers, 0 to 100 % of each side. */
  focus: { x: number; y: number };
  intensity: HeroIntensity;
}

/** The photo behind the header of the home (spec 61), without its bytes. */
export interface HeroImage extends HeroImageSettings {
  /** Changes only with a new file. */
  updatedAt: Date;
}

/** The hero photo with its bytes, read only to serve it. */
export interface HeroImageFile extends HeroImage {
  mimeType: ImageMimeType;
  data: Buffer;
}

export interface HomeCardText {
  title?: string;
  text?: string;
}

/**
 * The texts of the public home the admin wrote (spec 53). A missing one shows
 * the default text, which only the front knows.
 */
export interface HomeTexts {
  heroEyebrow?: string;
  heroTitle?: string;
  heroSubtitle?: string;
  reserveButton?: string;
  servicesTitle?: string;
  servicesSubtitle?: string;
  /** Always the three cards of the home, in order; an untouched one is `{}`. */
  cards?: HomeCardText[];
  servicesButton?: string;
  footerTagline?: string;
}

/** The business identity shown on the public site. */
export interface Branding {
  /** Trimmed, 1 to 60 characters, or null. */
  businessName: string | null;
  colors: BrandColors;
  logo: BrandLogo | null;
  homeTexts: HomeTexts;
  heroImage: HeroImage | null;
}

/** Name and colors, the part of the branding that is saved together. */
export type BrandingContent = Pick<Branding, 'businessName' | 'colors'>;

/** Default colors of the site (Haas light palette: light canvas, red-pink accents, blue buttons), used while no branding is saved. */
export const DEFAULT_COLORS: Readonly<BrandColors> = Object.freeze({
  accent: '#f62039',
  background: '#f9f2f2',
  text: '#111111',
  button: '#295294',
});

/** What the site shows while nothing has been saved. */
export const defaultBranding = (): Branding => ({
  businessName: null,
  colors: { ...DEFAULT_COLORS },
  logo: null,
  homeTexts: {},
  heroImage: null,
});
