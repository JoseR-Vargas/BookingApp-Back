import { describePaymentGatewayContract } from '../../application/ports/payment-gateway.contract';
import { FakePaymentGateway, signFakeWebhook } from './fake-payment.gateway';

const SECRET = 'test-secret';
const gateway = new FakePaymentGateway({
  secret: SECRET,
  checkoutBaseUrl: 'http://localhost:5173/plan/fake-checkout',
});

const body = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    id: 'evt_1',
    type: 'payment.succeeded',
    tenantSlug: 'sur',
    planId: 'pro',
    externalPaymentId: 'fake_pay_sur_pro',
    currentPeriodEnd: '2026-12-25T10:00:00.000Z',
    ...over,
  });

describe('FakePaymentGateway', () => {
  it('creates a deterministic payment with a local checkout link', async () => {
    const request = {
      reference: 'sur:pro',
      description: 'Plan Pro',
      amount: 190,
      currency: 'UYU',
      metadata: { tenant: 'sur', plan: 'pro' },
    };
    const first = await gateway.createCheckout(request);
    const second = await gateway.createCheckout(request);
    expect(first).toEqual(second);
    expect(first.externalPaymentId).toBe('fake_pay_sur_pro');
    const url = new URL(first.checkoutUrl);
    expect(url.origin + url.pathname).toBe(
      'http://localhost:5173/plan/fake-checkout',
    );
    expect(url.searchParams.get('payment')).toBe('fake_pay_sur_pro');
    expect(url.searchParams.get('plan')).toBe('pro');
    expect(url.searchParams.get('tenant')).toBe('sur');
  });

  it('verifies the HMAC-SHA256 hex signature of the raw body', () => {
    const raw = body();
    expect(gateway.verifySignature(raw, signFakeWebhook(SECRET, raw))).toBe(
      true,
    );
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['garbage', 'not-a-signature'],
    ['of another secret', signFakeWebhook('other', body())],
  ])('rejects a %s signature', (_name, signature) => {
    expect(gateway.verifySignature(body(), signature)).toBe(false);
  });

  it('rejects a signature of a different body', () => {
    const signature = signFakeWebhook(SECRET, body());
    expect(
      gateway.verifySignature(body({ planId: 'negocio' }), signature),
    ).toBe(false);
  });

  it('understands the event of a body', () => {
    expect(gateway.parseEvent(body())).toEqual({
      id: 'evt_1',
      type: 'payment.succeeded',
      metadata: { tenant: 'sur', plan: 'pro' },
      externalPaymentId: 'fake_pay_sur_pro',
      currentPeriodEnd: new Date('2026-12-25T10:00:00.000Z'),
    });
  });

  it('understands an event with only the required fields', () => {
    expect(
      gateway.parseEvent(
        JSON.stringify({ id: 'e', type: 'payment.failed', tenantSlug: 'sur' }),
      ),
    ).toEqual({
      id: 'e',
      type: 'payment.failed',
      metadata: { tenant: 'sur' },
      externalPaymentId: null,
      currentPeriodEnd: null,
    });
  });

  it.each([
    ['not JSON', 'nope'],
    ['not an object', '[]'],
    ['no id', JSON.stringify({ type: 'x', tenantSlug: 's' })],
    ['no type', JSON.stringify({ id: 'x', tenantSlug: 's' })],
    ['no tenantSlug', JSON.stringify({ id: 'x', type: 'x' })],
    ['an invalid date', body({ currentPeriodEnd: 'tomorrow' })],
  ])('does not understand %s', (_name, raw) => {
    expect(gateway.parseEvent(raw)).toBeNull();
  });

  it('simulates the cancellation and the resume, recording them', async () => {
    await gateway.cancelAtPeriodEnd('fake_pay_sur_pro');
    await gateway.resume('fake_pay_sur_pro');
    expect(gateway.calls).toEqual([
      { action: 'cancelAtPeriodEnd', externalPaymentId: 'fake_pay_sur_pro' },
      { action: 'resume', externalPaymentId: 'fake_pay_sur_pro' },
    ]);
  });
});

describePaymentGatewayContract('FakePaymentGateway', () => ({
  gateway,
  successWebhook: (request) => {
    const rawBody = JSON.stringify({
      id: 'evt_contract',
      type: 'payment.succeeded',
      tenantSlug: request.metadata.tenant,
      planId: request.metadata.plan,
      externalPaymentId: 'fake_pay_sur_pro',
    });
    return { rawBody, signature: signFakeWebhook(SECRET, rawBody) };
  },
}));
