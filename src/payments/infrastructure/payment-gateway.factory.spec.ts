import { HttpPort } from '../application/ports/http.port';
import {
  FakePaymentGateway,
  signFakeWebhook,
} from './fake/fake-payment.gateway';
import { MercadoPagoGateway } from './mercadopago/mercadopago.gateway';
import { selectPaymentGateway } from './payment-gateway.factory';

const noNetwork: HttpPort = {
  request: () => Promise.reject(new Error('no network in this test')),
};

describe('selectPaymentGateway (PAYMENT_GATEWAY)', () => {
  it('defaults to the fake gateway', () => {
    expect(selectPaymentGateway({})).toBeInstanceOf(FakePaymentGateway);
    expect(selectPaymentGateway({ PAYMENT_GATEWAY: 'fake' })).toBeInstanceOf(
      FakePaymentGateway,
    );
    expect(selectPaymentGateway({ PAYMENT_GATEWAY: '  ' })).toBeInstanceOf(
      FakePaymentGateway,
    );
  });

  it('uses PAYMENT_WEBHOOK_SECRET to sign and verify', () => {
    const chosen = selectPaymentGateway({ PAYMENT_WEBHOOK_SECRET: 'abc' });
    expect(chosen.verifySignature('x', signFakeWebhook('abc', 'x'))).toBe(true);
  });

  it('uses PAYMENT_FAKE_CHECKOUT_URL for the checkout link', async () => {
    const chosen = selectPaymentGateway({
      PAYMENT_FAKE_CHECKOUT_URL: 'http://localhost:9/pay',
    });
    const { checkoutUrl } = await chosen.createCheckout({
      reference: 'a:pro',
      description: 'Plan Pro',
      amount: 1,
      currency: 'UYU',
      metadata: { tenant: 'a', plan: 'pro' },
    });
    expect(checkoutUrl.startsWith('http://localhost:9/pay?')).toBe(true);
  });

  it('fails at startup, naming the value and the supported ones, for an unknown gateway', () => {
    expect(() => selectPaymentGateway({ PAYMENT_GATEWAY: 'stripe' })).toThrow(
      'PAYMENT_GATEWAY="stripe" is not supported. Supported values: fake, mercadopago.',
    );
  });

  describe('the fake gateway in production', () => {
    it('starts, warns that nothing can be collected, and cannot be paid with the public dev secret', () => {
      const warn = jest.fn();
      const chosen = selectPaymentGateway({ NODE_ENV: 'production' }, { warn });
      expect(chosen).toBeInstanceOf(FakePaymentGateway);
      expect(warn.mock.calls.map((call) => call[0] as string)).toEqual([
        'PAYMENT_GATEWAY is not "mercadopago" in production: paid plans cannot be charged',
        expect.stringContaining('no payment can be collected'),
      ]);
      // A webhook signed with the well-known development secret is refused.
      expect(
        chosen.verifySignature(
          'x',
          signFakeWebhook('dev-only-fake-webhook-secret', 'x'),
        ),
      ).toBe(false);
    });

    it('does not warn about the secret when one is configured, only that plans cannot be charged', () => {
      const warn = jest.fn();
      selectPaymentGateway(
        { NODE_ENV: 'production', PAYMENT_WEBHOOK_SECRET: 's' },
        { warn },
      );
      expect(warn.mock.calls).toEqual([
        [
          'PAYMENT_GATEWAY is not "mercadopago" in production: paid plans cannot be charged',
        ],
      ]);
    });
  });

  describe('Mercado Pago', () => {
    const credentials = {
      PAYMENT_GATEWAY: 'mercadopago',
      MERCADOPAGO_ACCESS_TOKEN: 'APP_USR-token',
      MERCADOPAGO_WEBHOOK_SECRET: 'secret',
    };

    it('is chosen with its credentials', () => {
      expect(
        selectPaymentGateway(credentials, { http: noNetwork }),
      ).toBeInstanceOf(MercadoPagoGateway);
    });

    it.each(['MERCADOPAGO_ACCESS_TOKEN', 'MERCADOPAGO_WEBHOOK_SECRET'])(
      'does not start without %s, and the message names it',
      (name) => {
        const env: Record<string, string | undefined> = { ...credentials };
        env[name] = ' ';
        expect(() => selectPaymentGateway(env, { http: noNetwork })).toThrow(
          `${name} is required when PAYMENT_GATEWAY=mercadopago.`,
        );
      },
    );
  });
});
