import {
  InvalidPaymentEvent,
  InvalidPlan,
  InvalidSubscriptionTransition,
  InvalidWebhookSignature,
  PlanLimitReached,
  SubscriptionEnded,
  SubscriptionNotFound,
} from '../../domain/billing.errors';
import { Subscription } from '../../domain/subscription';
import { NOW, buildBilling, signedEvent } from '../../billing.testing';
import {
  CheckoutRequest,
  PaymentGatewayError,
} from '../../../payments/domain/gateway.types';
import { EnvCheckoutReturn } from '../../infrastructure/config/env-checkout-return';
import { EnvPlanPrices } from '../../infrastructure/config/env-plan-prices';
import { StartCheckoutUseCase } from './start-checkout.use-case';

const DAY = 86_400_000;
const END = new Date(NOW.getTime() + 30 * DAY);

const sub = (over: Partial<Subscription> = {}): Subscription => ({
  planId: 'pro',
  status: 'active',
  currentPeriodEnd: END,
  cancelAtPeriodEnd: false,
  externalPaymentId: 'fake_pay_sur_pro',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

const ok = <T>(r: { ok: boolean; value?: T; error?: unknown }): T => {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r.error)}`);
  return r.value as T;
};

const succeeded = (over: Record<string, unknown> = {}) => ({
  id: 'evt_1',
  type: 'payment.succeeded',
  tenantSlug: 'sur',
  planId: 'pro',
  externalPaymentId: 'fake_pay_sur_pro',
  ...over,
});

describe('GetSubscriptionStatusUseCase', () => {
  it('answers null for a business without a subscription and does not count anything', async () => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      expect(ok(await b.status.execute())).toBeNull();
    });
    expect(b.usage.ranges).toEqual([]);
  });

  it('answers the plan, its limits and the usage of the current month', async () => {
    const b = buildBilling();
    b.usage.professionals = 2;
    b.usage.locations = 1;
    b.usage.bookings = 7;
    await b.inBusiness('sur', async () => {
      await b.subscriptions.save(sub({ cancelAtPeriodEnd: true }));
      expect(ok(await b.status.execute())).toEqual({
        planId: 'pro',
        status: 'active',
        currentPeriodEnd: END,
        cancelAtPeriodEnd: true,
        resumesLeft: 1,
        autoRenew: true,
        limits: {
          professionals: 12,
          locations: 2,
          bookingsPerMonth: 500,
          publicPage: true,
          reminders: true,
        },
        usage: { professionals: 2, locations: 1, bookingsThisMonth: 7 },
      });
    });
    expect(b.usage.ranges[0].start.toISOString()).toBe(
      '2026-11-01T00:00:00.000Z',
    );
    expect(b.usage.ranges[0].end.toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    );
  });

  it('reads canceled once a pending cancellation reaches the end of the period', async () => {
    const b = buildBilling({ now: new Date(END.getTime() + 1) });
    await b.inBusiness('sur', async () => {
      await b.subscriptions.save(sub({ cancelAtPeriodEnd: true }));
      expect(ok(await b.status.execute())).toMatchObject({
        status: 'canceled',
      });
    });
  });
});

describe('StartCheckoutUseCase', () => {
  it('asks the gateway for a payment of the business and answers its link', async () => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      const out = ok(await b.checkout.execute({ planId: 'pro' }));
      expect(out.externalPaymentId).toBe('fake_pay_sur_pro');
      expect(out.checkoutUrl).toContain(
        'http://localhost:5173/plan/fake-checkout?',
      );
    });
  });

  it('stores nothing until the payment is confirmed', async () => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      await b.checkout.execute({ planId: 'negocio' });
      await expect(b.subscriptions.find()).resolves.toBeNull();
    });
  });

  it.each([
    ['an unknown plan', 'enterprise'],
    ['nothing', undefined],
    ['a number', 3],
  ])('rejects %s', async (_name, planId) => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      const r = await b.checkout.execute({ planId });
      expect(!r.ok && r.error).toBeInstanceOf(InvalidPlan);
      expect(!r.ok && r.error.message).toBe('El plan elegido no existe.');
    });
  });

  it('rejects the free plan: it needs no payment', async () => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      const r = await b.checkout.execute({ planId: 'gratis' });
      expect(!r.ok && r.error.message).toBe(
        'El plan Gratis no requiere pago: elige un plan de pago.',
      );
    });
  });
});

describe('HandlePaymentWebhookUseCase', () => {
  const run = (
    b: ReturnType<typeof buildBilling>,
    event: Record<string, unknown>,
    secret?: string,
  ) => {
    const { rawBody, signature } = signedEvent(event, secret);
    return b.webhook.execute({ rawBody, signature });
  };
  const stored = (b: ReturnType<typeof buildBilling>, slug = 'sur') =>
    b.inBusiness(slug, () => b.subscriptions.find());

  it('rejects an event without a valid signature, changing nothing and recording nothing', async () => {
    const b = buildBilling();
    const { rawBody } = signedEvent(succeeded());
    for (const signature of [
      undefined,
      'bad',
      signedEvent(succeeded(), 'other').signature,
    ]) {
      const r = await b.webhook.execute({ rawBody, signature });
      expect(!r.ok && r.error).toBeInstanceOf(InvalidWebhookSignature);
    }
    await expect(stored(b)).resolves.toBeNull();
    await expect(b.events.has('evt_1')).resolves.toBe(false);
  });

  it('rejects a signed body it cannot understand', async () => {
    const b = buildBilling();
    const r = await run(b, { nothing: true });
    expect(!r.ok && r.error).toBeInstanceOf(InvalidPaymentEvent);
  });

  it('rejects an event of an unknown business', async () => {
    const b = buildBilling();
    const r = await run(b, succeeded({ tenantSlug: 'nadie' }));
    expect(!r.ok && r.error.kind).toBe('not-found');
  });

  it('payment.succeeded activates the subscription of the business of the event, with the period the gateway says', async () => {
    const b = buildBilling();
    const periodEnd = '2027-01-15T00:00:00.000Z';
    const r = await run(b, succeeded({ currentPeriodEnd: periodEnd }));
    expect(ok(r)).toEqual({ outcome: 'processed' });
    await expect(stored(b)).resolves.toEqual({
      planId: 'pro',
      status: 'active',
      currentPeriodEnd: new Date(periodEnd),
      cancelAtPeriodEnd: false,
      externalPaymentId: 'fake_pay_sur_pro',
      resumesLeft: 1,
      createdAt: NOW,
      updatedAt: NOW,
    });
    // Another business is untouched.
    await expect(stored(b, 'norte')).resolves.toBeNull();
  });

  it('without a period in the event, the payment covers 30 days from now', async () => {
    const b = buildBilling();
    await run(b, succeeded());
    expect((await stored(b))!.currentPeriodEnd).toEqual(END);
  });

  it('payment.succeeded without a plan is an invalid event and records nothing', async () => {
    const b = buildBilling();
    const r = await run(b, succeeded({ planId: undefined }));
    expect(!r.ok && r.error).toBeInstanceOf(InvalidPaymentEvent);
    await expect(b.events.has('evt_1')).resolves.toBe(false);
  });

  it('the same event twice changes nothing the second time', async () => {
    const b = buildBilling();
    await run(b, succeeded());
    const first = await stored(b);
    b.time.now = new Date(NOW.getTime() + 5 * DAY);
    const again = await run(b, succeeded());
    expect(ok(again)).toEqual({ outcome: 'duplicate' });
    await expect(stored(b)).resolves.toEqual(first);
  });

  it('payment.failed -> past_due, keeping the plan and the period', async () => {
    const b = buildBilling();
    await run(b, succeeded());
    await run(b, { id: 'evt_2', type: 'payment.failed', tenantSlug: 'sur' });
    await expect(stored(b)).resolves.toMatchObject({
      status: 'past_due',
      planId: 'pro',
      currentPeriodEnd: END,
    });
  });

  it('payment.succeeded after past_due -> active again', async () => {
    const b = buildBilling();
    await run(b, succeeded());
    await run(b, { id: 'evt_2', type: 'payment.failed', tenantSlug: 'sur' });
    await run(b, succeeded({ id: 'evt_3' }));
    await expect(stored(b)).resolves.toMatchObject({ status: 'active' });
  });

  it('subscription.canceled -> canceled', async () => {
    const b = buildBilling();
    await run(b, succeeded());
    await run(b, {
      id: 'evt_2',
      type: 'subscription.canceled',
      tenantSlug: 'sur',
    });
    await expect(stored(b)).resolves.toMatchObject({ status: 'canceled' });
  });

  it('subscription.trial_started -> trialing', async () => {
    const b = buildBilling();
    await run(b, succeeded({ type: 'subscription.trial_started' }));
    await expect(stored(b)).resolves.toMatchObject({
      status: 'trialing',
      planId: 'pro',
    });
  });

  it('an event that does not apply (failure with no subscription) is acknowledged, ignored and recorded', async () => {
    const b = buildBilling();
    const r = await run(b, {
      id: 'evt_9',
      type: 'payment.failed',
      tenantSlug: 'sur',
    });
    expect(ok(r)).toEqual({ outcome: 'ignored' });
    await expect(stored(b)).resolves.toBeNull();
    await expect(b.events.has('evt_9')).resolves.toBe(true);
  });

  it('an unknown event type is acknowledged, ignored and recorded', async () => {
    const b = buildBilling();
    const r = await run(b, {
      id: 'evt_x',
      type: 'invoice.created',
      tenantSlug: 'sur',
    });
    expect(ok(r)).toEqual({ outcome: 'ignored' });
    await expect(b.events.has('evt_x')).resolves.toBe(true);
  });

  describe('the notice of a failed charge (spec 31)', () => {
    const failed = (id: string) => ({
      id,
      type: 'payment.failed',
      tenantSlug: 'sur',
    });

    it('tells the business once, when it becomes past_due, and not on the retries', async () => {
      const b = buildBilling();
      await run(b, succeeded());
      await run(b, failed('evt_f1'));
      await run(b, failed('evt_f2'));
      await run(b, failed('evt_f3'));
      expect(b.failures.notified).toEqual([{ tenant: null, planId: 'pro' }]);
    });

    it('tells nothing for an approved payment or for a failure of a business with no subscription', async () => {
      const b = buildBilling();
      await run(b, failed('evt_f0'));
      await run(b, succeeded());
      expect(b.failures.notified).toEqual([]);
    });

    it('tells again after the business paid and failed again', async () => {
      const b = buildBilling();
      await run(b, succeeded());
      await run(b, failed('evt_f1'));
      await run(b, succeeded({ id: 'evt_2' }));
      await run(b, failed('evt_f2'));
      expect(b.failures.notified).toHaveLength(2);
    });

    it('keeps the event applied even when the notice cannot be sent', async () => {
      const b = buildBilling();
      await run(b, succeeded());
      b.failures.fail = true;
      const r = await run(b, failed('evt_f1'));
      expect(ok(r)).toEqual({ outcome: 'processed' });
      await expect(stored(b)).resolves.toMatchObject({ status: 'past_due' });
    });
  });
});

describe('CancelSubscriptionUseCase / ResumeSubscriptionUseCase', () => {
  it('cancel marks cancelAtPeriodEnd, keeps the status and tells the gateway', async () => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      await b.subscriptions.save(sub());
      const saved = ok(await b.cancel.execute());
      expect(saved).toMatchObject({
        status: 'active',
        cancelAtPeriodEnd: true,
        currentPeriodEnd: END,
      });
      await expect(b.subscriptions.find()).resolves.toEqual(saved);
    });
    expect(b.gateway.calls).toEqual([
      { action: 'cancelAtPeriodEnd', externalPaymentId: 'fake_pay_sur_pro' },
    ]);
  });

  it('cancel answers that the gateway is unavailable, and changes nothing, when the gateway fails (never a 500)', async () => {
    const b = buildBilling();
    jest
      .spyOn(b.gateway, 'cancelAtPeriodEnd')
      .mockRejectedValue(new PaymentGatewayError('down'));
    await b.inBusiness('sur', async () => {
      await b.subscriptions.save(sub());
      const result = await b.cancel.execute();
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.kind).toBe('unavailable');
        expect(result.error.message).toContain('No se cambió nada');
      }
      await expect(b.subscriptions.find()).resolves.toMatchObject({
        cancelAtPeriodEnd: false,
      });
    });
  });

  it('resume answers that the gateway is unavailable, and changes nothing, when the gateway fails', async () => {
    const b = buildBilling();
    jest
      .spyOn(b.gateway, 'resume')
      .mockRejectedValue(new PaymentGatewayError('cancelled'));
    await b.inBusiness('sur', async () => {
      await b.subscriptions.save(sub({ cancelAtPeriodEnd: true }));
      const result = await b.resume.execute();
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.kind).toBe('unavailable');
      await expect(b.subscriptions.find()).resolves.toMatchObject({
        cancelAtPeriodEnd: true,
      });
    });
  });

  it('the owner can undo one cancellation, not a second one: the second resume is refused and never reaches the gateway (spec 36)', async () => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      await b.subscriptions.save(sub());
      ok(await b.cancel.execute());
      ok(await b.resume.execute());
      ok(await b.cancel.execute()); // cancelling is always allowed
      const second = await b.resume.execute();
      expect(second.ok).toBe(false);
      if (!second.ok) {
        expect(second.error.kind).toBe('forbidden');
        expect(second.error.message).toBe(
          'Ya usaste tu reanudación. Si quieres seguir, contacta al administrador.',
        );
      }
      await expect(b.subscriptions.find()).resolves.toMatchObject({
        cancelAtPeriodEnd: true,
        resumesLeft: 0,
      });
    });
    expect(b.gateway.calls.map((c) => c.action)).toEqual([
      'cancelAtPeriodEnd',
      'resume',
      'cancelAtPeriodEnd',
    ]);
  });

  it('cancel twice does not tell the gateway twice', async () => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      await b.subscriptions.save(sub());
      await b.cancel.execute();
      await b.cancel.execute();
    });
    expect(b.gateway.calls).toHaveLength(1);
  });

  it('resume clears the pending cancellation and tells the gateway', async () => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      await b.subscriptions.save(sub({ cancelAtPeriodEnd: true }));
      expect(ok(await b.resume.execute())).toMatchObject({
        cancelAtPeriodEnd: false,
      });
    });
    expect(b.gateway.calls).toEqual([
      { action: 'resume', externalPaymentId: 'fake_pay_sur_pro' },
    ]);
  });

  it('a subscription without gateway payment id does not call the gateway', async () => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      await b.subscriptions.save(sub({ externalPaymentId: null }));
      await b.cancel.execute();
    });
    expect(b.gateway.calls).toEqual([]);
  });

  it('answer not-found without subscription and conflict when it does not apply, changing nothing', async () => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      const none = await b.cancel.execute();
      expect(!none.ok && none.error).toBeInstanceOf(SubscriptionNotFound);
      await b.subscriptions.save(sub());
      const nothingPending = await b.resume.execute();
      expect(!nothingPending.ok && nothingPending.error).toBeInstanceOf(
        InvalidSubscriptionTransition,
      );
      await b.subscriptions.save(sub({ status: 'canceled' }));
      const ended = await b.cancel.execute();
      expect(!ended.ok && ended.error).toBeInstanceOf(
        InvalidSubscriptionTransition,
      );
      await expect(b.subscriptions.find()).resolves.toMatchObject({
        status: 'canceled',
        cancelAtPeriodEnd: false,
      });
    });
    expect(b.gateway.calls).toEqual([]);
  });
});

describe('CheckPlanLimitUseCase (the plan gate)', () => {
  it('a business without a subscription is not governed by a plan', async () => {
    const b = buildBilling();
    b.usage.professionals = 99;
    await b.inBusiness('sur', async () => {
      for (const resource of ['professional', 'location', 'booking'] as const) {
        expect(ok(await b.gate.execute(resource))).toEqual({ governs: false });
      }
    });
    expect(b.usage.ranges).toEqual([]);
  });

  it('allows while under the limit and says the plan governs', async () => {
    const b = buildBilling();
    b.usage.professionals = 11;
    await b.inBusiness('sur', async () => {
      await b.subscriptions.save(sub());
      expect(ok(await b.gate.execute('professional'))).toEqual({
        governs: true,
      });
    });
  });

  it.each([
    [
      'professional',
      'professionals',
      12,
      'Alcanzaste el límite de profesionales del plan Pro (12 profesionales). Contrata el plan Negocio (hasta 20 profesionales) para ampliarlo.',
    ],
    [
      'location',
      'locations',
      2,
      'Alcanzaste el límite de locales del plan Pro (2 locales). Contrata el plan Negocio (hasta 5 locales) para ampliarlo.',
    ],
    [
      'booking',
      'bookings',
      500,
      'Alcanzaste el límite de reservas al mes del plan Pro (500 reservas al mes). Contrata el plan Negocio (hasta 2000 reservas al mes) para ampliarlo.',
    ],
  ] as const)(
    'refuses a %s at the limit with the message of the limit',
    async (resource, field, count, message) => {
      const b = buildBilling();
      b.usage[field] = count;
      await b.inBusiness('sur', async () => {
        await b.subscriptions.save(sub());
        const r = await b.gate.execute(resource);
        expect(!r.ok && r.error).toBeInstanceOf(PlanLimitReached);
        expect(!r.ok && r.error.message).toBe(message);
      });
    },
  );

  it('counts the bookings of the current month only', async () => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      await b.subscriptions.save(sub());
      await b.gate.execute('booking');
    });
    expect(b.usage.ranges).toEqual([
      {
        start: new Date('2026-11-01T00:00:00Z'),
        end: new Date('2026-12-01T00:00:00Z'),
      },
    ]);
  });

  it('past_due and trialing keep accepting bookings', async () => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      for (const status of ['past_due', 'trialing'] as const) {
        await b.subscriptions.save(sub({ status }));
        expect(ok(await b.gate.execute('booking'))).toEqual({ governs: true });
      }
    });
  });

  it('a canceled subscription refuses new bookings with its own message, but not other creations under the limit', async () => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      await b.subscriptions.save(sub({ status: 'canceled' }));
      const r = await b.gate.execute('booking');
      expect(!r.ok && r.error).toBeInstanceOf(SubscriptionEnded);
      expect(ok(await b.gate.execute('professional'))).toEqual({
        governs: true,
      });
    });
  });

  it('cancelAtPeriodEnd keeps accepting bookings until the period ends, then refuses', async () => {
    const b = buildBilling();
    await b.inBusiness('sur', async () => {
      await b.subscriptions.save(sub({ cancelAtPeriodEnd: true }));
      expect(ok(await b.gate.execute('booking'))).toEqual({ governs: true });
      b.time.now = END;
      const r = await b.gate.execute('booking');
      expect(!r.ok && r.error).toBeInstanceOf(SubscriptionEnded);
    });
  });

  it('the limits of a business are its own: another business with no subscription is free', async () => {
    const b = buildBilling();
    b.usage.professionals = 3;
    await b.inBusiness('sur', () => b.subscriptions.save(sub()));
    await b.inBusiness('norte', async () => {
      expect(ok(await b.gate.execute('professional'))).toEqual({
        governs: false,
      });
    });
  });
});

describe('StartCheckoutUseCase asks the gateway for what the owner pays (spec 29)', () => {
  const asked: CheckoutRequest[] = [];
  const recorder = {
    createCheckout: (request: CheckoutRequest) => {
      asked.push(request);
      return Promise.resolve({
        externalPaymentId: 'pre_1',
        checkoutUrl: 'https://pay.example/c/1',
      });
    },
  };
  const prices = new EnvPlanPrices({
    PLAN_PRICE_PRO: '190',
    PLAN_PRICE_NEGOCIO: '490',
  });

  beforeEach(() => {
    asked.length = 0;
  });

  it('sends the price of the plan in UYU, the payer, where to come back and whose purchase it is', async () => {
    const b = buildBilling();
    const checkout = new StartCheckoutUseCase(
      recorder,
      b.context,
      prices,
      new EnvCheckoutReturn({ PUBLIC_APP_URL: 'https://www.bookingapp.lat' }),
      b.subscriptions,
      b.tenantService,
    );
    await b.inBusiness('sur', async () => {
      const out = ok(
        await checkout.execute({
          planId: 'negocio',
          payerEmail: 'ana@example.com',
        }),
      );
      expect(out).toEqual({
        externalPaymentId: 'pre_1',
        checkoutUrl: 'https://pay.example/c/1',
      });
    });
    expect(asked).toEqual([
      {
        reference: 'sur:negocio',
        description: 'Plan Negocio de BookingApp (sur)',
        amount: 490,
        currency: 'UYU',
        payerEmail: 'ana@example.com',
        backUrl: 'https://www.bookingapp.lat/n/sur/admin/config',
        metadata: { tenant: 'sur', plan: 'negocio' },
      },
    ]);
  });

  it('asks nothing of the gateway for the free plan or an unknown one', async () => {
    const b = buildBilling();
    const checkout = new StartCheckoutUseCase(
      recorder,
      b.context,
      prices,
      new EnvCheckoutReturn({}),
      b.subscriptions,
      b.tenantService,
    );
    await b.inBusiness('sur', async () => {
      await checkout.execute({ planId: 'gratis' });
      await checkout.execute({ planId: 'enterprise' });
    });
    expect(asked).toEqual([]);
  });
});

describe('StartCheckoutUseCase and the free trial of the gateway (spec 35)', () => {
  const asked: CheckoutRequest[] = [];
  const recorder = {
    createCheckout: (request: CheckoutRequest) => {
      asked.push(request);
      return Promise.resolve({
        externalPaymentId: 'pre_1',
        checkoutUrl: 'https://pay.example/c/1',
      });
    },
  };
  const prices = new EnvPlanPrices({
    PLAN_PRICE_PRO: '410',
    PLAN_PRICE_NEGOCIO: '610',
  });
  const build2 = () => {
    const b = buildBilling();
    const checkout = new StartCheckoutUseCase(
      recorder,
      b.context,
      prices,
      new EnvCheckoutReturn({}),
      b.subscriptions,
      b.tenantService,
    );
    return { b, checkout };
  };
  beforeEach(() => {
    asked.length = 0;
  });

  it('asks for the 21 days of free trial for a business born with the trial with a card and no subscription yet', async () => {
    const { b, checkout } = build2();
    b.tenantStore.rows.find((t) => t.slug === 'sur')!.requiresCard = true;
    await b.inBusiness('sur', () => checkout.execute({ planId: 'pro' }));
    expect(asked[0].trialDays).toBe(21);
  });

  it('asks for no free trial for a business that never had that kind of trial', async () => {
    const { b, checkout } = build2();
    await b.inBusiness('sur', () => checkout.execute({ planId: 'pro' }));
    expect(asked[0].trialDays).toBeUndefined();
  });

  it('asks for no free trial when the business already had a subscription: the trial is used once', async () => {
    const { b, checkout } = build2();
    b.tenantStore.rows.find((t) => t.slug === 'sur')!.requiresCard = true;
    await b.inBusiness('sur', async () => {
      await b.subscriptions.save({
        planId: 'pro',
        status: 'canceled',
        currentPeriodEnd: NOW,
        cancelAtPeriodEnd: false,
        externalPaymentId: 'pre_0',
        createdAt: NOW,
        updatedAt: NOW,
      });
      await checkout.execute({ planId: 'negocio' });
    });
    expect(asked[0].trialDays).toBeUndefined();
  });
});
