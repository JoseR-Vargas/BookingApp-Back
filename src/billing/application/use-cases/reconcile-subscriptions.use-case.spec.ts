import { RecurringState } from '../../../payments/domain/gateway.types';
import { PaymentGatewayError } from '../../../payments/domain/gateway.types';
import { Subscription } from '../../domain/subscription';
import { buildBilling, NOW } from '../../billing.testing';
import { ReconcileSubscriptionsUseCase } from './reconcile-subscriptions.use-case';

const DAY = 24 * 60 * 60 * 1000;

const sub = (over: Partial<Subscription> = {}): Subscription => ({
  planId: 'pro',
  status: 'active',
  currentPeriodEnd: new Date(NOW.getTime() - 2 * DAY),
  cancelAtPeriodEnd: false,
  externalPaymentId: 'fake_pay_sur_pro',
  createdAt: new Date('2026-10-01T00:00:00.000Z'),
  updatedAt: new Date('2026-10-01T00:00:00.000Z'),
  ...over,
});

/** The subscriptions of the installation, as the directory lists them. */
const directoryOf = (
  rows: { tenantId: string; subscription: Subscription }[],
) => ({
  list: () => Promise.resolve(rows),
});

function setup(rows: { tenantId: string; subscription: Subscription }[]) {
  const b = buildBilling();
  const reconcile = new ReconcileSubscriptionsUseCase(
    directoryOf(rows),
    b.gateway,
    b.applyGateway,
    { now: () => b.time.now },
  );
  return { b, reconcile };
}

const state = (over: Partial<RecurringState> = {}): RecurringState => ({
  status: 'active',
  metadata: { tenant: 'sur', plan: 'pro' },
  nextPaymentDate: new Date(NOW.getTime() + 28 * DAY),
  chargedCount: 1,
  ...over,
});

describe('ReconcileSubscriptionsUseCase (spec 31)', () => {
  it('extends a subscription the gateway already charged (the notice was lost)', async () => {
    const { b, reconcile } = setup([
      { tenantId: 'id-sur', subscription: sub() },
    ]);
    await b.inBusiness('sur', () => b.subscriptions.save(sub()));
    b.gateway.states.set('fake_pay_sur_pro', state());

    const report = await reconcile.execute();

    expect(report).toEqual({ checked: 1, changed: 1, failed: 0, errors: [] });
    const after = await b.inBusiness('sur', () => b.subscriptions.find());
    expect(after).toMatchObject({
      status: 'active',
      currentPeriodEnd: new Date(NOW.getTime() + 28 * DAY),
    });
  });

  it('cancels a subscription the gateway ended', async () => {
    const { b, reconcile } = setup([
      { tenantId: 'id-sur', subscription: sub() },
    ]);
    await b.inBusiness('sur', () => b.subscriptions.save(sub()));
    b.gateway.states.set(
      'fake_pay_sur_pro',
      state({ status: 'canceled', nextPaymentDate: null }),
    );

    expect((await reconcile.execute()).changed).toBe(1);
    expect(
      (await b.inBusiness('sur', () => b.subscriptions.find()))?.status,
    ).toBe('canceled');
  });

  it('changes nothing when the gateway has no news, and a second run changes nothing either', async () => {
    const { b, reconcile } = setup([
      { tenantId: 'id-sur', subscription: sub() },
    ]);
    await b.inBusiness('sur', () => b.subscriptions.save(sub()));
    // The gateway says active with the same period end: no payment since.
    b.gateway.states.set(
      'fake_pay_sur_pro',
      state({ nextPaymentDate: sub().currentPeriodEnd }),
    );
    expect(await reconcile.execute()).toEqual({
      checked: 1,
      changed: 0,
      failed: 0,
      errors: [],
    });

    b.gateway.states.set('fake_pay_sur_pro', state());
    expect((await reconcile.execute()).changed).toBe(1);
    expect((await reconcile.execute()).changed).toBe(0);
  });

  it('leaves alone a paused subscription, a canceled one, one with no gateway id and one that ends far away', async () => {
    const rows = [
      {
        tenantId: 'a',
        subscription: sub({ externalPaymentId: 'fake_pay_a_pro' }),
      },
      {
        tenantId: 'b',
        subscription: sub({
          status: 'canceled',
          externalPaymentId: 'fake_pay_b_pro',
        }),
      },
      { tenantId: 'c', subscription: sub({ externalPaymentId: null }) },
      {
        tenantId: 'd',
        subscription: sub({
          externalPaymentId: 'fake_pay_d_pro',
          currentPeriodEnd: new Date(NOW.getTime() + 20 * DAY),
        }),
      },
    ];
    const { b, reconcile } = setup(rows);
    b.gateway.states.set(
      'fake_pay_a_pro',
      state({ status: 'paused', metadata: { tenant: 'a', plan: 'pro' } }),
    );

    expect(await reconcile.execute()).toEqual({
      checked: 1,
      changed: 0,
      failed: 0,
      errors: [],
    });
  });

  it('keeps going when the gateway fails on one subscription', async () => {
    const rows = [
      {
        tenantId: 'id-nope',
        subscription: sub({ externalPaymentId: 'fake_pay_nope_pro' }),
      },
      { tenantId: 'id-sur', subscription: sub() },
    ];
    const { b, reconcile } = setup(rows);
    await b.inBusiness('sur', () => b.subscriptions.save(sub()));
    const real = b.gateway.statusOf.bind(b.gateway);
    b.gateway.statusOf = (id: string) =>
      id === 'fake_pay_nope_pro'
        ? Promise.reject(new PaymentGatewayError('boom'))
        : real(id);
    b.gateway.states.set('fake_pay_sur_pro', state());

    expect(await reconcile.execute()).toEqual({
      checked: 2,
      changed: 1,
      failed: 1,
      errors: ['boom'],
    });
  });

  it('looks at no more than 25 subscriptions per run, the most overdue first', async () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({
      tenantId: `t${i}`,
      subscription: sub({
        externalPaymentId: `fake_pay_t${i}_pro`,
        currentPeriodEnd: new Date(NOW.getTime() - (i + 1) * DAY),
      }),
    }));
    const { b, reconcile } = setup(rows);
    const asked: string[] = [];
    b.gateway.statusOf = (id: string) => {
      asked.push(id);
      return Promise.resolve(state({ status: 'paused', metadata: {} }));
    };

    expect((await reconcile.execute()).checked).toBe(25);
    expect(asked[0]).toBe('fake_pay_t29_pro');
  });

  describe('a cancellation the gateway does not know (spec 35)', () => {
    const pending = (over: Partial<Subscription> = {}) =>
      sub({
        cancelAtPeriodEnd: true,
        currentPeriodEnd: new Date(NOW.getTime() + 20 * DAY),
        ...over,
      });

    it('asks the gateway again to stop charging when we said cancelled and it still charges', async () => {
      const { b, reconcile } = setup([
        { tenantId: 'id-sur', subscription: pending() },
      ]);
      await b.inBusiness('sur', () => b.subscriptions.save(pending()));
      b.gateway.states.set('fake_pay_sur_pro', state());
      const report = await reconcile.execute();
      expect(b.gateway.calls).toEqual([
        { action: 'cancelAtPeriodEnd', externalPaymentId: 'fake_pay_sur_pro' },
      ]);
      expect(report).toMatchObject({ failed: 0, changed: 1 });
    });

    it('leaves it alone when the gateway already stopped charging', async () => {
      const { b, reconcile } = setup([
        { tenantId: 'id-sur', subscription: pending() },
      ]);
      b.gateway.states.set('fake_pay_sur_pro', state({ status: 'paused' }));
      const report = await reconcile.execute();
      expect(b.gateway.calls).toEqual([]);
      expect(report.changed).toBe(0);
    });

    it('reports it when the gateway cannot be asked, and goes on', async () => {
      const { b, reconcile } = setup([
        { tenantId: 'id-sur', subscription: pending() },
      ]);
      b.gateway.states.set('fake_pay_sur_pro', state());
      jest
        .spyOn(b.gateway, 'cancelAtPeriodEnd')
        .mockRejectedValue(new PaymentGatewayError('down'));
      const report = await reconcile.execute();
      expect(report.failed).toBe(1);
    });
  });
});
