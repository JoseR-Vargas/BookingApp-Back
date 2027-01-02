import { aTenant, buildPlatform } from '../../platform.testing';
import { PlatformBusinessReader } from '../platform-business-reader';
import { ChangeCountryUseCase } from './change-country.use-case';

const build = () => {
  const fakes = buildPlatform();
  fakes.tenants.rows = [aTenant()];
  const reader = new PlatformBusinessReader(
    fakes.tenants,
    fakes.subscriptions,
    fakes.usage,
    fakes.clock,
  );
  return {
    fakes,
    change: new ChangeCountryUseCase(
      reader,
      fakes.bookingCounter,
      fakes.lifecycle,
      fakes.tenantCache,
      fakes.audit,
    ),
  };
};

describe('ChangeCountryUseCase (spec 60)', () => {
  it('changes the country, forgets the cached business and records it', async () => {
    const { fakes, change } = build();

    const result = await change.execute('id-sur', 'AR');

    expect(result.ok && result.value.country).toBe('AR');
    expect(fakes.tenantCache.slugs).toEqual(['sur']);
    expect(fakes.audit.entries).toEqual([
      {
        businessId: 'id-sur',
        action: 'change-country',
        from: 'UY',
        to: 'AR',
        detail: null,
      },
    ]);
  });

  it('refuses it when the business has any booking, and changes nothing', async () => {
    const { fakes, change } = build();
    fakes.bookingCounter.counts.set('id-sur', 1);

    const result = await change.execute('id-sur', 'AR');

    if (result.ok) throw new Error('expected an Err');
    expect(result.error.kind).toBe('conflict');
    expect(result.error.message).toBe(
      'No se puede cambiar el país: el negocio ya tiene reservas.',
    );
    expect(fakes.tenants.rows[0].country).toBe('UY');
    expect(fakes.lifecycle.calls).toEqual([]);
    expect(fakes.audit.entries).toEqual([]);
  });

  it.each(['BR', 'ar', undefined, null, 7])(
    'refuses the country %p',
    async (country) => {
      const { fakes, change } = build();
      const result = await change.execute('id-sur', country);
      if (result.ok) throw new Error('expected an Err');
      expect(result.error.kind).toBe('validation');
      expect(result.error.message).toBe('El país no está disponible.');
      expect(fakes.lifecycle.calls).toEqual([]);
    },
  );

  it('answers the business as it is when the country is the same, even with bookings', async () => {
    const { fakes, change } = build();
    fakes.bookingCounter.counts.set('id-sur', 3);
    const result = await change.execute('id-sur', 'UY');
    expect(result.ok && result.value.country).toBe('UY');
    expect(fakes.lifecycle.calls).toEqual([]);
    expect(fakes.audit.entries).toEqual([]);
  });

  it('answers not found for a business that does not exist', async () => {
    const { change } = build();
    const result = await change.execute('nope', 'AR');
    if (result.ok) throw new Error('expected an Err');
    expect(result.error.kind).toBe('not-found');
  });
});
