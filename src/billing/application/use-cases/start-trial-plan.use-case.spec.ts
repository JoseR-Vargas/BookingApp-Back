import { buildBilling, NOW } from '../../billing.testing';
import { StartTrialPlanUseCase } from './start-trial-plan.use-case';

const DAY = 24 * 60 * 60 * 1000;

describe('StartTrialPlanUseCase (spec 33)', () => {
  const build = () => {
    const b = buildBilling();
    const start = new StartTrialPlanUseCase(b.subscriptions, b.subscriptions, {
      now: () => b.time.now,
    });
    return { b, start };
  };

  it('gives the business the plan Pro as a trial that ends when the trial ends', async () => {
    const { b, start } = build();
    const endsAt = new Date(NOW.getTime() + 21 * DAY);
    await b.inBusiness('sur', () => start.execute(endsAt));
    await expect(
      b.inBusiness('sur', () => b.subscriptions.find()),
    ).resolves.toEqual({
      planId: 'pro',
      status: 'trialing',
      currentPeriodEnd: endsAt,
      cancelAtPeriodEnd: false,
      externalPaymentId: null,
      resumesLeft: 1,
      createdAt: NOW,
      updatedAt: NOW,
    });
  });

  it('applies the limits of Pro to the trial', async () => {
    const { b, start } = build();
    await b.inBusiness('sur', async () => {
      await start.execute(new Date(NOW.getTime() + 21 * DAY));
      b.usage.professionals = 11;
      expect((await b.gate.execute('professional')).ok).toBe(true);
      b.usage.professionals = 12;
      const refused = await b.gate.execute('professional');
      expect(!refused.ok && refused.error.message).toContain(
        'plan Pro (12 profesionales)',
      );
      b.usage.bookings = 500;
      const booking = await b.gate.execute('booking');
      expect(!booking.ok && booking.error.message).toContain(
        '500 reservas al mes',
      );
    });
  });

  it('is replaced by the plan the owner pays for', async () => {
    const { b, start } = build();
    await b.inBusiness('sur', () =>
      start.execute(new Date(NOW.getTime() + 21 * DAY)),
    );
    await b.webhook.execute({
      ...(await import('../../billing.testing')).signedEvent({
        id: 'evt_1',
        type: 'payment.succeeded',
        tenantSlug: 'sur',
        planId: 'negocio',
        externalPaymentId: 'fake_pay_sur_negocio',
      }),
    });
    await expect(
      b.inBusiness('sur', () => b.subscriptions.find()),
    ).resolves.toMatchObject({
      planId: 'negocio',
      status: 'active',
    });
  });
});
