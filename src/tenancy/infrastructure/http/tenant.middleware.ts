// ===== MIDDLEWARE DE NEGOCIO =====
// The HTTP edge of the tenancy: it reads `X-Tenant` (or `?tenant=` on a read of a file), resolves
// the business and runs the rest of the request inside its scope (spec 18).
//
//   - no header  -> the default business;
//   - a valid, existing and active business -> that one;
//   - an invalid or unknown slug -> 404 `Negocio no encontrado`;
//   - a suspended business -> 403 `Este negocio no está disponible.`.

import { Inject, Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import {
  TENANT_SCOPE,
  TenantScope,
} from '../../../shared/application/tenant-context.port';
import { TenantService } from '../../application/tenant.service';

/** The header that names the business of a request. */
export const TENANT_HEADER = 'x-tenant';

/** The query parameter that names the business of a file (a photo, the logo). */
export const TENANT_QUERY = 'tenant';

/**
 * The business a request names, or undefined when it names none (the default business answers).
 *
 * The header is the rule. The query is accepted only on a read (GET and HEAD): an `<img>` tag
 * cannot send a header, so the photos of the professionals and the logo carry the business in
 * their URL. A request that changes data never takes its business from the query.
 */
export function slugOfRequest(request: Request): string | undefined {
  const header = request.headers[TENANT_HEADER];
  const fromHeader = Array.isArray(header) ? header[0] : header;
  if (fromHeader && fromHeader.trim() !== '') return fromHeader;

  const reads = request.method === 'GET' || request.method === 'HEAD';
  const fromQuery = request.query?.[TENANT_QUERY];
  if (reads && typeof fromQuery === 'string' && fromQuery.trim() !== '') {
    return fromQuery;
  }
  return undefined;
}

@Injectable()
export class TenantMiddleware implements NestMiddleware {
  constructor(
    private readonly tenants: TenantService,
    @Inject(TENANT_SCOPE) private readonly scope: TenantScope,
  ) {}

  async use(
    request: Request,
    _response: Response,
    next: NextFunction,
  ): Promise<void> {
    const slug = slugOfRequest(request);
    const resolved = slug
      ? await this.tenants.resolve(slug)
      : await this.tenants.resolveDefault();
    if (!resolved.ok) {
      // The filter of the project turns it into the 404 or the 403.
      throw resolved.error;
    }
    const tenant = resolved.value;
    this.scope.run(
      { id: tenant.id, slug: tenant.slug, isDefault: tenant.isDefault },
      next,
    );
  }
}
