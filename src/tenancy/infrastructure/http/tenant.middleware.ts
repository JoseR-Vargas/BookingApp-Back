// ===== MIDDLEWARE DE NEGOCIO =====
// The HTTP edge of the tenancy: it reads `X-Tenant` (or `?tenant=` on a read of a file), resolves
// the business and runs the rest of the request inside its scope (spec 18).
//
//   - no header  -> the default business;
//   - a valid, existing and active business -> that one;
//   - an invalid or unknown slug -> 404 `Negocio no encontrado`;
//   - a suspended business -> 403 `Este negocio no está disponible.`;
//   - a business whose trial is over or whose plan is not paid (spec 32) -> 404 `Negocio no encontrado`
//     on everything public. The panel of its owner (`/api/admin/*`) keeps answering: without it the
//     owner could not pay.

import { Inject, Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import {
  TENANT_SCOPE,
  TenantScope,
} from '../../../shared/application/tenant-context.port';
import {
  TENANT_ACCESS_GATE,
  TenantAccessGate,
} from '../../application/ports/tenant-access-gate.port';
import { TenantService } from '../../application/tenant.service';
import { TenantNotFound } from '../../domain/tenant.errors';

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

/**
 * What a business with no access still answers: the panel of its owner (`/admin/*`) and the routes of the
 * bookings that the dashboard reads and edits (the list, the statistics, the poll of the ids, and one booking
 * to see, change or delete). All of them are guarded by the session of the panel. What the public does stays
 * closed: booking, asking the availability and cancelling with a token.
 */
export function isPanelRequest(path: string, method = 'GET'): boolean {
  if (/^\/(api\/)?admin(\/|$)/.test(path)) return true;
  const bookings = /^\/(api\/)?bookings(\/[^/]+)?$/.exec(path);
  if (!bookings) return false;
  const rest = bookings[2];
  if (!rest) return method === 'GET'; // the list; POST is the public booking
  if (rest === '/availability' || rest === '/cancel') return false;
  if (rest === '/statistics' || rest === '/ids') return method === 'GET';
  return method === 'GET' || method === 'PATCH' || method === 'DELETE';
}

@Injectable()
export class TenantMiddleware implements NestMiddleware {
  constructor(
    private readonly tenants: TenantService,
    @Inject(TENANT_SCOPE) private readonly scope: TenantScope,
    @Inject(TENANT_ACCESS_GATE) private readonly access: TenantAccessGate,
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
    // The gate reads the subscription of the business, so it runs inside its scope.
    await this.scope.run(
      { id: tenant.id, slug: tenant.slug, isDefault: tenant.isDefault },
      async () => {
        if (
          !isPanelRequest(request.path, request.method) &&
          !(await this.access.isOpen(tenant))
        ) {
          throw new TenantNotFound();
        }
        next();
      },
    );
  }
}
