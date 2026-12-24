// ===== PUERTO: URL PÚBLICA DEL SITIO (spec 45) =====

export interface SiteUrl {
  /** The base URL of the site without a trailing slash, or null when it is not a valid http(s) URL. */
  read(): string | null;
}

export const SEO_SITE_URL = Symbol('SEO_SITE_URL');
