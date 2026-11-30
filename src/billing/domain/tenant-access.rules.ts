// ===== ACCESS OF A BUSINESS (spec 32) =====
// Whether the public side of a business answers. Pure: the clock and the subscription come in.
//
// - With a subscription, what counts is what it reads now (`effectiveStatus`, spec 31): `canceled`
//   closes the business, `active` and `past_due` (grace) keep it open.
// - With no subscription, the trial decides: it closes the business when its time is over.
// - A business with neither (the default one) is never closed.
import { Subscription } from './subscription';
import { effectiveStatus } from './subscription.rules';

export type TenantAccess = 'open' | 'expired';

export function tenantAccessOf(
  tenant: { trialEndsAt: Date | null },
  subscription: Subscription | null,
  now: Date,
): TenantAccess {
  if (subscription) {
    return effectiveStatus(subscription, now) === 'canceled'
      ? 'expired'
      : 'open';
  }
  if (tenant.trialEndsAt && now.getTime() >= tenant.trialEndsAt.getTime()) {
    return 'expired';
  }
  return 'open';
}
