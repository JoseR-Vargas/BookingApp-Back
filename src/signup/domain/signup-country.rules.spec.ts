import { chooseSignupCountry } from './signup-country.rules';

const message = (
  given: unknown,
  enabled: Parameters<typeof chooseSignupCountry>[1],
) => {
  const result = chooseSignupCountry(given, enabled);
  if (result.ok) throw new Error('expected an Err');
  expect(result.error.kind).toBe('validation');
  return result.error.message;
};

describe('chooseSignupCountry', () => {
  it('takes an enabled country', () => {
    expect(chooseSignupCountry('AR', ['UY', 'AR'])).toEqual({
      ok: true,
      value: 'AR',
    });
  });

  it('takes the only enabled country when none is named', () => {
    expect(chooseSignupCountry(undefined, ['AR'])).toEqual({
      ok: true,
      value: 'AR',
    });
  });

  it('asks for one when there are several', () => {
    expect(message(undefined, ['UY', 'AR'])).toBe('Elige el país del negocio.');
  });

  it.each(['AR', 'BR', 'uy', '', null])(
    'refuses %p when only Uruguay is enabled',
    (given) => {
      expect(message(given, ['UY'])).toBe('El país no está disponible.');
    },
  );
});
