// ===== CASO DE USO: ARMAR EL SITEMAP (spec 45) =====
// The pages of the product first, then the booking page of every business
// that can take bookings. Without a valid public URL no sitemap is built: a
// sitemap with relative URLs is invalid.

import { Inject, Injectable } from '@nestjs/common';
import { Result, err, ok } from '../../../shared/domain/result';
import { isIndexable } from '../../domain/indexable-business';
import { SiteUrlMissing } from '../../domain/seo.errors';
import { SITE_PAGES, businessPath, sitemapXml } from '../../domain/sitemap';
import {
  BusinessIndexSource,
  SEO_BUSINESS_INDEX_SOURCE,
} from '../ports/business-index-source.port';
import { SEO_SITE_URL, SiteUrl } from '../ports/site-url.port';

@Injectable()
export class BuildSitemapUseCase {
  constructor(
    @Inject(SEO_BUSINESS_INDEX_SOURCE)
    private readonly businesses: BusinessIndexSource,
    @Inject(SEO_SITE_URL) private readonly siteUrl: SiteUrl,
  ) {}

  async execute(): Promise<Result<string, SiteUrlMissing>> {
    const baseUrl = this.siteUrl.read();
    if (baseUrl === null) return err(new SiteUrlMissing());
    const facts = await this.businesses.listFacts();
    const businessPaths = facts
      .filter(isIndexable)
      .map(({ slug }) => businessPath(slug));
    return ok(sitemapXml(baseUrl, [...SITE_PAGES, ...businessPaths]));
  }
}
