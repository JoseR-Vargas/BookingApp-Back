// ===== PUERTO: NEGOCIOS PARA EL SITEMAP (spec 45) =====
import { BusinessIndexFacts } from '../../domain/indexable-business';

export interface BusinessIndexSource {
  /** The facts of every business of the installation, in directory order. */
  listFacts(): Promise<BusinessIndexFacts[]>;
}

export const SEO_BUSINESS_INDEX_SOURCE = Symbol('SEO_BUSINESS_INDEX_SOURCE');
