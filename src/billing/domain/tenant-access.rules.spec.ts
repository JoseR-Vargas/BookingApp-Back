import { Subscription } from './subscription';
import { tenantAccessOf } from './tenant-access.rules';

const NOW = new Date('2026-11-29T10:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const at = (ms: number) => new Date(NOW.getTime() + ms);

const sub = (over: Partial<Subscription> = {}): Subscription => ({
  planId: 'pro',
  status: 'active',
  currentPeriodEnd: at(10 * DAY),
  cancelAtPeriodEnd: false,
  externalPaymentId: 'pre_1',
  createdAt: at(-20 * DAY),
  updatedAt: at(-20 * DAY),
  ...over,
});

describe('tenantAccessOf (spec 32)', () => {
  describe('with no subscription (the trial)', () => {
    it('is open while the trial runs', () => {
      expect(tenantAccessOf({ trialEndsAt: at(DAY) }, null, NOW)).toBe('open');
    });

    it('is expired from the instant the trial ends', () => {
      expect(tenantAccessOf({ trialEndsAt: NOW }, null, NOW)).toBe('expired');
      expect(tenantAccessOf({ trialEndsAt: at(-DAY) }, null, NOW)).toBe(
        'expired',
      );
      expect(tenantAccessOf({ trialEndsAt: at(1) }, null, NOW)).toBe('open');
    });

    it('is open for a business that never had a trial (the default one)', () => {
      expect(tenantAccessOf({ trialEndsAt: null }, null, NOW)).toBe('open');
    });
  });

  describe('with a subscription', () => {
    it('is open while it pays, even when the trial is long over', () => {
      expect(tenantAccessOf({ trialEndsAt: at(-30 * DAY) }, sub(), NOW)).toBe(
        'open',
      );
    });

    it('stays open in the days of grace and with a pending payment', () => {
      const late = sub({ currentPeriodEnd: at(-2 * DAY) });
      expect(tenantAccessOf({ trialEndsAt: null }, late, NOW)).toBe('open');
      expect(
        tenantAccessOf({ trialEndsAt: null }, sub({ status: 'past_due' }), NOW),
      ).toBe('open');
    });

    it('is expired when the subscription reads canceled', () => {
      expect(
        tenantAccessOf({ trialEndsAt: null }, sub({ status: 'canceled' }), NOW),
      ).toBe('expired');
      expect(
        tenantAccessOf(
          { trialEndsAt: null },
          sub({ currentPeriodEnd: at(-12 * DAY) }),
          NOW,
        ),
      ).toBe('expired');
    });

    it('a canceled subscription does not reopen with a trial that has time left', () => {
      expect(
        tenantAccessOf(
          { trialEndsAt: at(5 * DAY) },
          sub({ status: 'canceled' }),
          NOW,
        ),
      ).toBe('expired');
    });
  });
});
