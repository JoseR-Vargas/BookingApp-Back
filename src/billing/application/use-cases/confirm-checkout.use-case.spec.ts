import { RecurringState } from '../../../payments/domain/gateway.types';
import { PaymentGatewayError } from '../../../payments/domain/gateway.types';
import { buildBilling, NOW } from '../../billing.testing';
import { ConfirmCheckoutUseCase } from './confirm-checkout.use-case';

const DAY = 24 * 60 * 60 * 1000;

const state = (over: Partial<RecurringState> = {}): RecurringState => ({
  status: 'active',
  metadata: { tenant: 'sur', plan: 'pro' },
  nextPaymentDate: new Date(NOW.getTime() + 21 * DAY),
  chargedCount: 0,
  ...over,
});

describe('ConfirmCheckoutUseCase (spec 35)', () => {
  const build = () => {
    const b = buildBilling();
    const confirm = new ConfirmCheckoutUseCase(
      b.gateway,
      b.context,
      b.applyGateway,
    );
    return { b, confirm };
  };

  it('starts the trial from what the gateway says, without waiting for its notice', async () => {
    const { b, confirm } = build();
    b.gateway.states.set('pre_1', state());
    const result = await b.inBusiness('sur', () => confirm.execute('pre_1'));
    expect(result).toEqual({ ok: true, value: { confirmed: true } });
    await expect(
      b.inBusiness('sur', () => b.subscriptions.find()),
    ).resolves.toMatchObject({
      planId: 'pro',
      status: 'trialing',
      externalPaymentId: 'pre_1',
      currentPeriodEnd: new Date(NOW.getTime() + 21 * DAY),
    });
  });

  it('makes it active when the gateway already charged', async () => {
    const { b, confirm } = build();
    b.gateway.states.set('pre_1', state({ chargedCount: 1 }));
    await b.inBusiness('sur', () => confirm.execute('pre_1'));
    expect(
      (await b.inBusiness('sur', () => b.subscriptions.find()))?.status,
    ).toBe('active');
  });

  it('is the same as the notice: running it twice, or after the notice, changes nothing more', async () => {
    const { b, confirm } = build();
    b.gateway.states.set('pre_1', state());
    await b.inBusiness('sur', () => confirm.execute('pre_1'));
    const first = await b.inBusiness('sur', () => b.subscriptions.find());
    const again = await b.inBusiness('sur', () => confirm.execute('pre_1'));
    expect(again.ok).toBe(true);
    expect(await b.inBusiness('sur', () => b.subscriptions.find())).toEqual(
      first,
    );
  });

  it('refuses a subscription that belongs to another business, and stores nothing', async () => {
    const { b, confirm } = build();
    b.gateway.states.set(
      'pre_1',
      state({ metadata: { tenant: 'norte', plan: 'pro' } }),
    );
    const result = await b.inBusiness('sur', () => confirm.execute('pre_1'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe('forbidden');
    await expect(
      b.inBusiness('sur', () => b.subscriptions.find()),
    ).resolves.toBeNull();
    await expect(
      b.inBusiness('norte', () => b.subscriptions.find()),
    ).resolves.toBeNull();
  });

  it('refuses a subscription that is not ours (no facts of ours)', async () => {
    const { b, confirm } = build();
    b.gateway.states.set('pre_1', state({ metadata: {} }));
    const result = await b.inBusiness('sur', () => confirm.execute('pre_1'));
    expect(result.ok).toBe(false);
  });

  it.each(['pending', 'paused', 'canceled'] as const)(
    'says it is not confirmed yet, and changes nothing, when the gateway says %s',
    async (status) => {
      const { b, confirm } = build();
      b.gateway.states.set('pre_1', state({ status }));
      const result = await b.inBusiness('sur', () => confirm.execute('pre_1'));
      expect(result).toEqual({ ok: true, value: { confirmed: false } });
      await expect(
        b.inBusiness('sur', () => b.subscriptions.find()),
      ).resolves.toBeNull();
    },
  );

  it.each([[''], [42], ['a b'], ['x'.repeat(200)]])(
    'refuses %j as the id of a subscription, without asking the gateway',
    async (id) => {
      const { b, confirm } = build();
      const asked = jest.spyOn(b.gateway, 'statusOf');
      const result = await b.inBusiness('sur', () => confirm.execute(id));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.kind).toBe('validation');
      expect(asked).not.toHaveBeenCalled();
    },
  );

  it('answers that the gateway is not available when it fails, and changes nothing', async () => {
    const { b, confirm } = build();
    jest
      .spyOn(b.gateway, 'statusOf')
      .mockRejectedValue(new PaymentGatewayError('down'));
    const result = await b.inBusiness('sur', () => confirm.execute('pre_1'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe('unavailable');
    await expect(
      b.inBusiness('sur', () => b.subscriptions.find()),
    ).resolves.toBeNull();
  });

  it('finds the subscription of the business by itself when the owner brings no id', async () => {
    const { b, confirm } = build();
    b.gateway.states.set('pre_1', state());
    const result = await b.inBusiness('sur', () => confirm.execute(undefined));
    expect(result).toEqual({ ok: true, value: { confirmed: true } });
    await expect(
      b.inBusiness('sur', () => b.subscriptions.find()),
    ).resolves.toMatchObject({
      status: 'trialing',
      externalPaymentId: 'pre_1',
    });
  });

  it('says it is not confirmed when the gateway has no subscription of the business', async () => {
    const { b, confirm } = build();
    b.gateway.states.set(
      'pre_1',
      state({ metadata: { tenant: 'norte', plan: 'pro' } }),
    );
    const result = await b.inBusiness('sur', () => confirm.execute(undefined));
    expect(result).toEqual({ ok: true, value: { confirmed: false } });
    await expect(
      b.inBusiness('sur', () => b.subscriptions.find()),
    ).resolves.toBeNull();
  });
});
