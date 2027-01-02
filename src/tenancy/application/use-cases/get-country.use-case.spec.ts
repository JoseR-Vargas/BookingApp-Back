import { Tenant } from '../../domain/tenant';
import { TenantService } from '../tenant.service';
import { GetCountryUseCase } from './get-country.use-case';

const build = (slug: string) => {
  const argentine = {
    id: 'id-sur',
    slug: 'sur',
    country: 'AR',
    status: 'active',
  } as Tenant;
  const reader = {
    findBySlug: (given: string) =>
      Promise.resolve(given === 'sur' ? argentine : null),
    findDefault: () => Promise.resolve(null),
    insert: () => Promise.reject(new Error('not used')),
  };
  return new GetCountryUseCase(
    new TenantService(reader, reader, { now: () => new Date() }),
    { current: () => ({ id: 'id-sur', slug }) },
  );
};

describe('GetCountryUseCase (spec 60)', () => {
  it('answers the country of the business in force', async () => {
    expect(await build('sur').execute()).toEqual({ ok: true, value: 'AR' });
  });

  it('answers not found for a business that does not exist', async () => {
    const result = await build('nope').execute();
    if (result.ok) throw new Error('expected an Err');
    expect(result.error.kind).toBe('not-found');
  });
});
