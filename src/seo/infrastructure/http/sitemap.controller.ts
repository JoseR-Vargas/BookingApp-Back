import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { respond } from '../../../shared/infrastructure/http/respond';
import { BuildSitemapUseCase } from '../../application/use-cases/build-sitemap.use-case';

/** How long the browser and the edge keep the sitemap. */
export const SITEMAP_CACHE_CONTROL = 'public, max-age=3600, s-maxage=3600';

/**
 * The sitemap of the product and its businesses (spec 45). It belongs to no
 * business (the tenant middleware exempts it). The businesses change every day
 * but Google asks for it a few times a day: the browser and the edge keep it an
 * hour, which also caps the reads it costs.
 */
@Controller('seo')
export class SitemapController {
  constructor(private readonly buildSitemap: BuildSitemapUseCase) {}

  /**
   * The headers are set only on a sitemap: `@Header` would also stamp the 503,
   * and the edge would keep an error for an hour with an XML content type.
   */
  @Get('sitemap.xml')
  async sitemap(
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const xml = respond(await this.buildSitemap.execute());
    response.setHeader('Content-Type', 'application/xml; charset=utf-8');
    response.setHeader('Cache-Control', SITEMAP_CACHE_CONTROL);
    return xml;
  }
}
