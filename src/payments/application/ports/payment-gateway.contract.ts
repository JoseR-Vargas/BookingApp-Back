// ===== CONTRACT: WHAT EVERY PAYMENT GATEWAY MUST DO =====
// One suite, run against every adapter (Liskov): whoever uses a `PaymentGateway` can swap one for
// another without noticing. An adapter file calls `describePaymentGatewayContract` with a factory
// that builds it and a `fixture` that knows how to talk to it (a signed webhook, what to pretend
// the gateway answers).
import { PaymentGateway } from './payment-gateway.port';
import { CheckoutRequest, WebhookContext } from '../../domain/gateway.types';

export interface GatewayFixture {
  gateway: PaymentGateway;
  /** A webhook the gateway really sent for a successful payment of `request`. */
  successWebhook(request: CheckoutRequest): {
    rawBody: string;
    signature: string;
    context?: WebhookContext;
  };
}

export const CONTRACT_REQUEST: CheckoutRequest = {
  reference: 'sur:pro',
  description: 'Plan Pro de BookingApp (sur)',
  amount: 190,
  currency: 'UYU',
  payerEmail: 'ana@example.com',
  backUrl: 'https://app.example.com/n/sur/admin/config',
  metadata: { tenant: 'sur', plan: 'pro' },
};

export function describePaymentGatewayContract(
  name: string,
  build: () => GatewayFixture,
): void {
  describe(`${name} honours the PaymentGateway contract`, () => {
    it('answers where the payer pays and the id of the payment', async () => {
      const { gateway } = build();
      const checkout = await gateway.createCheckout(CONTRACT_REQUEST);
      expect(checkout.externalPaymentId).not.toBe('');
      expect(() => new URL(checkout.checkoutUrl)).not.toThrow();
    });

    it('accepts the webhook it signed, and understands it with the facts the caller sent', async () => {
      const fixture = build();
      const sent = fixture.successWebhook(CONTRACT_REQUEST);
      expect(
        fixture.gateway.verifySignature(
          sent.rawBody,
          sent.signature,
          sent.context,
        ),
      ).toBe(true);
      const event = await fixture.gateway.parseEvent(
        sent.rawBody,
        sent.context,
      );
      expect(event).not.toBeNull();
      expect(event?.type).toBe('payment.succeeded');
      expect(event?.metadata).toEqual(CONTRACT_REQUEST.metadata);
      expect(event?.id).not.toBe('');
    });

    it.each([
      ['no signature', undefined],
      ['an empty signature', ''],
      ['a made-up signature', 'ts=1,v1=deadbeef'],
    ])('refuses a webhook with %s', (_name, signature) => {
      const fixture = build();
      const sent = fixture.successWebhook(CONTRACT_REQUEST);
      expect(
        fixture.gateway.verifySignature(sent.rawBody, signature, sent.context),
      ).toBe(false);
    });

    it('does not understand a body that is not an event', async () => {
      const { gateway } = build();
      await expect(
        Promise.resolve(gateway.parseEvent('this is not json')),
      ).resolves.toBeNull();
    });

    it('says what it knows of a payment: a state, and the facts of the caller', async () => {
      const { gateway } = build();
      const state = await gateway.statusOf('pre_1');
      expect(['active', 'paused', 'canceled', 'pending']).toContain(
        state.status,
      );
      expect(state.metadata).toBeDefined();
    });

    it('can stop and resume the charging of a payment', async () => {
      const { gateway } = build();
      await expect(gateway.cancelAtPeriodEnd('pay_1')).resolves.toBeUndefined();
      await expect(gateway.resume('pay_1')).resolves.toBeUndefined();
    });
  });
}
