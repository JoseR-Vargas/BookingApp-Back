import { EnvCheckoutReturn } from './env-checkout-return';
import { EnvPlanPrices, createPlanPrices } from './env-plan-prices';

describe('EnvPlanPrices', () => {
  it('reads the monthly price of each paid plan, in UYU by default', () => {
    const prices = new EnvPlanPrices({
      PLAN_PRICE_PRO: '190',
      PLAN_PRICE_NEGOCIO: '490.5',
    });
    expect(prices.currency).toBe('UYU');
    expect(prices.priceOf('pro')).toBe(190);
    expect(prices.priceOf('negocio')).toBe(490.5);
    expect(prices.priceOf('gratis')).toBeNull();
  });

  it('takes the currency from PAYMENT_CURRENCY', () => {
    expect(new EnvPlanPrices({ PAYMENT_CURRENCY: ' usd ' }).currency).toBe(
      'USD',
    );
  });

  it.each(['', ' ', 'abc', '0', '-5'])('treats %j as no price', (raw) => {
    expect(
      new EnvPlanPrices({ PLAN_PRICE_PRO: raw }).priceOf('pro'),
    ).toBeNull();
  });
});

describe('createPlanPrices', () => {
  it('does not ask for prices when the gateway does not charge (fake)', () => {
    expect(() => createPlanPrices({})).not.toThrow();
    expect(() => createPlanPrices({ PAYMENT_GATEWAY: 'fake' })).not.toThrow();
  });

  it.each([
    ['PLAN_PRICE_PRO', { PLAN_PRICE_NEGOCIO: '490' }],
    ['PLAN_PRICE_NEGOCIO', { PLAN_PRICE_PRO: '190' }],
    ['PLAN_PRICE_PRO', { PLAN_PRICE_PRO: 'cheap', PLAN_PRICE_NEGOCIO: '490' }],
  ])(
    'does not start with Mercado Pago when %s is missing or not a number',
    (name, env) => {
      expect(() =>
        createPlanPrices({ PAYMENT_GATEWAY: 'mercadopago', ...env }),
      ).toThrow(
        `${name} must be a positive number when PAYMENT_GATEWAY=mercadopago.`,
      );
    },
  );

  it('starts with Mercado Pago when both prices are set', () => {
    expect(() =>
      createPlanPrices({
        PAYMENT_GATEWAY: 'mercadopago',
        PLAN_PRICE_PRO: '190',
        PLAN_PRICE_NEGOCIO: '490',
      }),
    ).not.toThrow();
  });
});

describe('EnvCheckoutReturn', () => {
  it('returns to the panel of the business, under its own path', () => {
    const back = new EnvCheckoutReturn({
      PUBLIC_APP_URL: 'https://www.bookingapp.lat/',
    });
    expect(back.backUrl({ slug: 'sur', isDefault: false })).toBe(
      'https://www.bookingapp.lat/n/sur/admin/config',
    );
    expect(back.backUrl({ slug: 'principal', isDefault: true })).toBe(
      'https://www.bookingapp.lat/admin/config',
    );
  });

  it('prefers PAYMENT_BACK_URL and says nothing when there is no public address', () => {
    expect(
      new EnvCheckoutReturn({
        PAYMENT_BACK_URL: 'https://pay.example.com',
        PUBLIC_APP_URL: 'https://x.example.com',
      }).backUrl({ slug: 'a' }),
    ).toBe('https://pay.example.com/n/a/admin/config');
    expect(new EnvCheckoutReturn({}).backUrl({ slug: 'a' })).toBeUndefined();
    expect(
      new EnvCheckoutReturn({ PUBLIC_APP_URL: 'not a url' }).backUrl({
        slug: 'a',
      }),
    ).toBeUndefined();
  });
});
