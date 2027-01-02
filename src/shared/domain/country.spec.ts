import { currencyOf, isCountry } from './country';

describe('country rules', () => {
  it('derives the currency from the country', () => {
    expect(currencyOf('UY')).toBe('UYU');
    expect(currencyOf('AR')).toBe('ARS');
  });

  it.each(['UY', 'AR'])('accepts %s', (value) => {
    expect(isCountry(value)).toBe(true);
  });

  it.each(['uy', 'BR', '', 'toString', null, undefined, 1, ['UY']])(
    'rejects %p',
    (value) => {
      expect(isCountry(value)).toBe(false);
    },
  );
});
