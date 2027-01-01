import { DomainError } from '../../shared/domain/domain-error';
import { Err, Result } from '../../shared/domain/result';
import { ServiceSelectionFailedError } from './catalog.errors';
import { chooseDuration, checkPricing } from './service-duration.rules';

const van = {
  name: 'Van',
  price: 10000,
  duration: 120,
  pricing: 'hourly' as const,
  maxDuration: 480,
};
const pack = {
  name: 'Paquete',
  price: 50000,
  duration: 340,
  pricing: 'fixed' as const,
  maxDuration: null,
};

const messageOf = (result: Result<unknown, DomainError>) => {
  expect(result.ok).toBe(false);
  return (result as Err<DomainError>).error.message;
};

describe('chooseDuration', () => {
  it.each([
    [120, 20000],
    [150, 25000],
    [480, 80000],
  ])('charges %i minutes by the hour', (minutes, price) => {
    expect(chooseDuration([van], minutes)).toEqual({
      ok: true,
      value: [{ ...van, duration: minutes, price }],
    });
  });

  it('rounds the half hour of an odd price', () => {
    const chosen = chooseDuration([{ ...van, price: 999 }], 150);
    expect(chosen.ok && chosen.value[0].price).toBe(2498);
  });

  it('takes the minimum when it is asked for', () => {
    const chosen = chooseDuration([van], 'minimum');
    expect(chosen.ok && chosen.value[0]).toMatchObject({
      duration: 120,
      price: 20000,
    });
  });

  it.each([90, 130, 510, 150.5, Number.NaN, '180'])(
    'rejects %p minutes',
    (minutes) => {
      const result = chooseDuration([van], minutes as number);
      expect((result as Err<DomainError>).error).toBeInstanceOf(
        ServiceSelectionFailedError,
      );
      expect(messageOf(result)).toBe(
        'Van se reserva de 2 h a 8 h, de a media hora',
      );
    },
  );

  it.each([undefined, { kept: undefined }])(
    'needs the hours (%p)',
    (requested) => {
      expect(messageOf(chooseDuration([van], requested))).toBe(
        'debes elegir cuántas horas quieres reservar',
      );
    },
  );

  it('never combines a service by the hour', () => {
    for (const services of [
      [van, pack],
      [pack, van],
      [van, van],
    ]) {
      expect(messageOf(chooseDuration(services, 120))).toBe(
        'Este servicio se reserva por horas: no se combina con otros servicios.',
      );
    }
  });

  it('leaves the services of fixed price as they are', () => {
    expect(chooseDuration([pack, pack], undefined)).toEqual({
      ok: true,
      value: [pack, pack],
    });
    expect(chooseDuration([pack], 'minimum')).toEqual({
      ok: true,
      value: [pack],
    });
  });

  it('refuses a duration for a fixed price', () => {
    expect(messageOf(chooseDuration([pack], 60))).toBe(
      'Paquete tiene una duración fija',
    );
  });

  it('a kept duration only counts while the service is by the hour', () => {
    expect(chooseDuration([pack], { kept: 180 })).toEqual({
      ok: true,
      value: [pack],
    });
    const chosen = chooseDuration([van], { kept: 180 });
    expect(chosen.ok && chosen.value[0].price).toBe(30000);
  });
});

describe('checkPricing', () => {
  it('accepts valid services of both kinds', () => {
    expect(checkPricing(van).ok).toBe(true);
    expect(checkPricing(pack).ok).toBe(true);
    expect(
      checkPricing({ pricing: 'hourly', duration: 30, maxDuration: 1440 }).ok,
    ).toBe(true);
  });

  it.each([
    [
      { ...pack, duration: 481 },
      'duration must be an integer between 5 and 480',
    ],
    [
      { ...pack, maxDuration: 500 },
      'Un servicio de precio fijo no lleva un máximo de horas.',
    ],
    [{ ...van, maxDuration: null }, 'Ingresa el máximo de horas.'],
    [
      { ...van, maxDuration: 90 },
      'El máximo de horas no puede ser menor que el mínimo.',
    ],
    [
      { ...van, duration: 45 },
      'Las horas van de a media hora, entre 0,5 y 24.',
    ],
    [
      { ...van, maxDuration: 1470 },
      'Las horas van de a media hora, entre 0,5 y 24.',
    ],
  ])('rejects %j', (service, message) => {
    expect(messageOf(checkPricing(service))).toBe(message);
  });
});
