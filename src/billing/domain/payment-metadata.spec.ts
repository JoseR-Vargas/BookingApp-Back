import { GatewayEvent } from '../../payments/domain/gateway.types';
import { checkoutMetadata, toPaymentEvent } from './payment-metadata';

const event = (over: Partial<GatewayEvent> = {}): GatewayEvent => ({
  id: 'evt',
  type: 'payment.succeeded',
  metadata: { tenant: 'sur', plan: 'pro' },
  externalPaymentId: 'pre_1',
  currentPeriodEnd: new Date('2026-12-26T10:00:00.000Z'),
  ...over,
});

describe('payment metadata', () => {
  it('names the business and the plan of the purchase', () => {
    expect(checkoutMetadata('sur', 'pro')).toEqual({
      tenant: 'sur',
      plan: 'pro',
    });
  });

  it('turns a gateway event into a billing event', () => {
    expect(toPaymentEvent(event())).toEqual({
      id: 'evt',
      type: 'payment.succeeded',
      tenantSlug: 'sur',
      planId: 'pro',
      externalPaymentId: 'pre_1',
      currentPeriodEnd: new Date('2026-12-26T10:00:00.000Z'),
    });
  });

  it('accepts an event with no plan (a failure or a cancellation)', () => {
    expect(
      toPaymentEvent(event({ metadata: { tenant: 'sur' } }))?.planId,
    ).toBeNull();
  });

  it('does not understand an event with no business or with a plan that does not exist', () => {
    expect(toPaymentEvent(event({ metadata: { plan: 'pro' } }))).toBeNull();
    expect(
      toPaymentEvent(
        event({ metadata: { tenant: 'sur', plan: 'enterprise' } }),
      ),
    ).toBeNull();
  });
});
