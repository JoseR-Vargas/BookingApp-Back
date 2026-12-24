// ===== MÓDULO DE SEO (spec 45) =====
// Composition root of the sitemap: the only place where its ports are bound to
// adapters. It reads the businesses (tenancy), whether they answer the public
// (billing) and their catalog.

import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { CatalogModule } from '../catalog/catalog.module';
import { EnvPublicAppUrl } from '../email/infrastructure/env-public-app-url';
import { TenancyModule } from '../tenancy/tenancy.module';
import { SEO_BUSINESS_INDEX_SOURCE } from './application/ports/business-index-source.port';
import { SEO_SERVICE_COUNTER } from './application/ports/service-counter.port';
import { SEO_SITE_URL } from './application/ports/site-url.port';
import { BuildSitemapUseCase } from './application/use-cases/build-sitemap.use-case';
import { CatalogFacadeServiceCounter } from './infrastructure/catalog/catalog-facade.service-counter';
import { SitemapController } from './infrastructure/http/sitemap.controller';
import { TenantDirectoryBusinessIndexSource } from './infrastructure/tenancy/tenant-directory-business-index-source';

@Module({
  imports: [
    // The list of the businesses, their scope and their trial.
    TenancyModule,
    // The access gate of the public side (spec 32).
    BillingModule,
    // The services of each business.
    CatalogModule,
  ],
  controllers: [SitemapController],
  providers: [
    {
      provide: SEO_BUSINESS_INDEX_SOURCE,
      useClass: TenantDirectoryBusinessIndexSource,
    },
    { provide: SEO_SERVICE_COUNTER, useClass: CatalogFacadeServiceCounter },
    // The same `PUBLIC_APP_URL` the emails link to, without the business:
    // the sitemap needs the plain base of the site.
    { provide: SEO_SITE_URL, useClass: EnvPublicAppUrl },
    BuildSitemapUseCase,
  ],
})
export class SeoModule {}
