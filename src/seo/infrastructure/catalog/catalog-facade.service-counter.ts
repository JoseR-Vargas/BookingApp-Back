// ===== SERVICIOS DEL CATÁLOGO, POR LA FACHADA (spec 45) =====
import { Injectable } from '@nestjs/common';
import { CatalogService } from '../../../catalog/catalog.service';
import { ServiceCounter } from '../../application/ports/service-counter.port';

/**
 * Counts the services of the public catalog of the business in force through
 * the temporary `CatalogService` facade, the same reader the booking page and
 * availability use, so the sitemap counts exactly what the visitor sees.
 *
 * PROVISIONAL: replaced by the catalog use cases when the facade is deleted.
 */
@Injectable()
export class CatalogFacadeServiceCounter implements ServiceCounter {
  constructor(private readonly catalog: CatalogService) {}

  async countOffered(): Promise<number> {
    const { services } = await this.catalog.getCatalog();
    return services.length;
  }
}
