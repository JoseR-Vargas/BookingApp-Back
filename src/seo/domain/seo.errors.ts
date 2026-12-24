// ===== ERRORES DE SEO (spec 45) =====
import { DomainError } from '../../shared/domain/domain-error';

/**
 * `PUBLIC_APP_URL` is missing or is not an http(s) URL: the sitemap needs
 * absolute URLs, so none is built with relative ones. It answers 503.
 */
export class SiteUrlMissing extends DomainError {
  constructor() {
    super('unavailable', 'La URL pública del sitio no está configurada.');
  }
}
