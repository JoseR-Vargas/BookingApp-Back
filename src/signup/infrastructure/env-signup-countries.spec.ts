import { EnvSignupCountries } from './env-signup-countries';

const enabled = (value?: string) =>
  new EnvSignupCountries({ SIGNUP_COUNTRIES: value }).enabled();

describe('EnvSignupCountries', () => {
  it.each([undefined, '', '  '])('is only Uruguay for %p', (value) => {
    expect(enabled(value)).toEqual(['UY']);
  });

  it('reads the list, without repeating a country', () => {
    expect(enabled('UY,AR')).toEqual(['UY', 'AR']);
    expect(enabled(' ar , uy, AR ')).toEqual(['AR', 'UY']);
  });

  it.each(['BR', 'UY,XX', 'UY;AR', ','])(
    'refuses to start with %p and names the variable',
    (value) => {
      expect(() => enabled(value)).toThrow('SIGNUP_COUNTRIES');
    },
  );
});
