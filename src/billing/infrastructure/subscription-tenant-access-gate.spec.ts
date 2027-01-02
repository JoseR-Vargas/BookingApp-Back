import { Tenant } from '../../tenancy/domain/tenant';
import { Subscription } from '../domain/subscription';
import { SubscriptionTenantAccessGate } from './subscription-tenant-access-gate';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-11-29T10:00:00Z');

const tenant = (over: Partial<Tenant> = {}): Tenant => ({
  id: 't1',
  slug: 'sur',
  name: 'Sur',
  country: 'UY',
  status: 'active',
  isDefault: false,
  createdAt: NOW,
  trialEndsAt: null,
  bookingQuota: null,
  storageQuotaBytes: null,
  storageUsedBytes: 0,
  storageMeasuredAt: null,
  ...over,
});

const sub = (over: Partial<Subscription> = {}): Subscription => ({
  planId: 'pro',
  status: 'active',
  currentPeriodEnd: new Date(NOW.getTime() + 10 * DAY),
  cancelAtPeriodEnd: false,
  externalPaymentId: 'pre_1',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

function build(current: { value: Subscription | null }) {
  const clock = { time: NOW };
  const reads = { count: 0 };
  const gate = new SubscriptionTenantAccessGate(
    {
      find: () => {
        reads.count++;
        return Promise.resolve(current.value);
      },
    },
    { now: () => clock.time },
  );
  return { gate, clock, reads };
}

describe('SubscriptionTenantAccessGate (spec 32)', () => {
  it('opens a business in its trial, closes it when the trial is over, and opens it again with a paid plan', async () => {
    const current = { value: null as Subscription | null };
    const { gate, clock } = build(current);
    const inTrial = tenant({ trialEndsAt: new Date(NOW.getTime() + DAY) });
    expect(await gate.isOpen(inTrial)).toBe(true);

    clock.time = new Date(NOW.getTime() + 40 * 1000 + 2 * DAY);
    expect(await gate.isOpen(inTrial)).toBe(false);

    current.value = sub({
      currentPeriodEnd: new Date(clock.time.getTime() + 20 * DAY),
    });
    clock.time = new Date(clock.time.getTime() + 40 * 1000);
    expect(await gate.isOpen(inTrial)).toBe(true);
  });

  it('closes a business whose subscription is canceled', async () => {
    const { gate } = build({ value: sub({ status: 'canceled' }) });
    expect(await gate.isOpen(tenant())).toBe(false);
  });

  it('never closes the default business, which has no trial and no subscription', async () => {
    const { gate } = build({ value: null });
    expect(await gate.isOpen(tenant({ isDefault: true }))).toBe(true);
  });

  it('remembers the answer of a business for 30 seconds, and only for that business', async () => {
    const { gate, clock, reads } = build({ value: null });
    await gate.isOpen(tenant());
    await gate.isOpen(tenant());
    expect(reads.count).toBe(1);
    await gate.isOpen(tenant({ id: 't2', slug: 'norte' }));
    expect(reads.count).toBe(2);
    clock.time = new Date(NOW.getTime() + 31 * 1000);
    await gate.isOpen(tenant());
    expect(reads.count).toBe(3);
  });

  it('closes a business that has not confirmed its email, and opens it the moment it does (spec 34)', async () => {
    const { gate } = build({ value: null });
    const pending = tenant({
      emailVerifiedAt: null,
      trialEndsAt: new Date(NOW.getTime() + DAY),
    });
    expect(await gate.isOpen(pending)).toBe(false);
    expect(await gate.isOpen({ ...pending, emailVerifiedAt: NOW })).toBe(true);
  });
});
