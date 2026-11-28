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
