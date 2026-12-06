import { TenantMiddleware } from './tenant.middleware';
import { TenantNotFound } from '../../domain/tenant.errors';
import { ok } from '../../../shared/domain/result';
import type { Request } from 'express';
import { slugOfRequest } from './tenant.middleware';

const request = (
  method: string,
  headers: Record<string, string | string[]> = {},
  query: Record<string, unknown> = {},
): Request => ({ method, headers, query }) as unknown as Request;

describe('slugOfRequest', () => {
  it('reads the business of the X-Tenant header', () => {
    expect(slugOfRequest(request('GET', { 'x-tenant': 'sur' }))).toBe('sur');
    expect(slugOfRequest(request('POST', { 'x-tenant': 'sur' }))).toBe('sur');
  });

  it('takes the first value when the header comes repeated', () => {
    expect(
      slugOfRequest(request('GET', { 'x-tenant': ['sur', 'norte'] })),
    ).toBe('sur');
  });

  // An <img> tag cannot send a header: the photos and the logo name their business in the URL.
  it('reads the business of the query of a GET (the files of the business)', () => {
    expect(slugOfRequest(request('GET', {}, { tenant: 'sur' }))).toBe('sur');
    expect(slugOfRequest(request('HEAD', {}, { tenant: 'sur' }))).toBe('sur');
  });

  it('prefers the header over the query', () => {
    expect(
      slugOfRequest(request('GET', { 'x-tenant': 'sur' }, { tenant: 'norte' })),
    ).toBe('sur');
  });

  it('never reads the business of the query of a request that changes data', () => {
    expect(
      slugOfRequest(request('POST', {}, { tenant: 'sur' })),
    ).toBeUndefined();
    expect(
      slugOfRequest(request('PUT', {}, { tenant: 'sur' })),
    ).toBeUndefined();
    expect(
      slugOfRequest(request('DELETE', {}, { tenant: 'sur' })),
    ).toBeUndefined();
  });

  it('ignores a query that is not a text', () => {
    expect(
      slugOfRequest(request('GET', {}, { tenant: ['a', 'b'] })),
    ).toBeUndefined();
    expect(
      slugOfRequest(request('GET', {}, { tenant: { x: 1 } })),
    ).toBeUndefined();
  });

  it('answers undefined when nothing names a business (the default one is used)', () => {
    expect(slugOfRequest(request('GET'))).toBeUndefined();
    expect(slugOfRequest(request('GET', { 'x-tenant': '  ' }))).toBeUndefined();
  });
});

describe('TenantMiddleware and the access of the business (spec 32)', () => {
  const tenant = {
    id: 't1',
    slug: 'sur',
    name: 'Sur',
    status: 'active' as const,
    isDefault: false,
    createdAt: new Date(),
    trialEndsAt: null,
    bookingQuota: null,
    storageQuotaBytes: null,
    storageUsedBytes: 0,
    storageMeasuredAt: null,
  };
  const build = (open: boolean) => {
    const seen: string[] = [];
    const middleware = new TenantMiddleware(
      {
        resolve: () => Promise.resolve(ok(tenant)),
        resolveDefault: () => Promise.resolve(ok(tenant)),
      } as never,
      { run: (_t: unknown, fn: () => unknown) => fn() } as never,
      { isOpen: () => Promise.resolve(open) },
    );
    const run = async (path: string, method = 'GET') => {
      const next = jest.fn();
      const request = {
        headers: { 'x-tenant': 'sur' },
        query: {},
        method,
        path,
        originalUrl: path,
      };
      const outcome = await middleware
        .use(request as never, {} as never, next)
        .then(
          () => 'next',
          (e: unknown) => e,
        );
      seen.push(path);
      return { outcome, next };
    };
    return { run };
  };

  it('lets everything through while the business is open', async () => {
    const { run } = build(true);
    expect((await run('/api/catalog')).next).toHaveBeenCalled();
  });

  it.each([
    '/api/catalog',
    '/api/availability',
    '/api/bookings',
    '/api/branding',
    '/api/catalog/professionals/x/photo',
  ])(
    'answers "not found" on %s when the business is closed, and never runs the route',
    async (path) => {
      const { run } = build(false);
      const { outcome, next } = await run(
        path,
        path === '/api/bookings' ? 'POST' : 'GET',
      );
      expect(outcome).toBeInstanceOf(TenantNotFound);
      expect((outcome as Error).message).toBe('Negocio no encontrado');
      expect(next).not.toHaveBeenCalled();
    },
  );

  it.each([
    '/api/admin/session',
    '/api/admin/subscription/checkout',
    '/api/admin/catalog',
    '/api/bookings/ids',
  ])(
    'still answers the panel of the owner on %s when the business is closed',
    async (path) => {
      const { run } = build(false);
      expect((await run(path)).next).toHaveBeenCalled();
    },
  );

  // The dashboard of the owner reads the bookings of its own business: without it a business that
  // still waits for its plan showed three "Error cargando..." toasts (spec 35). These routes are
  // guarded by the admin session; the gate only has to let them reach it.
  it.each([
    ['GET', '/api/bookings'],
    ['GET', '/api/bookings/statistics'],
    ['GET', '/api/bookings/ids'],
    ['GET', '/api/bookings/6578a1b2c3d4e5f607182930'],
    ['PATCH', '/api/bookings/6578a1b2c3d4e5f607182930'],
    ['DELETE', '/api/bookings/6578a1b2c3d4e5f607182930'],
  ])(
    'lets the owner reach %s %s while the business is closed',
    async (method, path) => {
      const { run } = build(false);
      expect((await run(path, method)).next).toHaveBeenCalled();
    },
  );

  // What the public does stays closed: nobody books, checks the availability or cancels a business
  // that does not answer.
  it.each([
    ['POST', '/api/bookings'],
    ['POST', '/api/bookings/availability'],
    ['GET', '/api/bookings/cancel/some-token'],
    ['POST', '/api/bookings/cancel/some-token'],
    ['PUT', '/api/bookings'],
  ])('keeps %s %s closed to the public', async (method, path) => {
    const { run } = build(false);
    const { outcome, next } = await run(path, method);
    expect(outcome).toBeInstanceOf(TenantNotFound);
    expect(next).not.toHaveBeenCalled();
  });
});
