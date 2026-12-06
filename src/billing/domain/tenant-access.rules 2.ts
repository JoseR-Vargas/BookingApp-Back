// ===== ACCESS OF A BUSINESS (spec 32) =====
// Whether the public side of a business answers. Pure: the clock and the subscription come in.
//
// - With a subscription, what counts is what it reads now (`effectiveStatus`, spec 31): `canceled`
//   closes the business, `active` and `past_due` (grace) keep it open.
// - With no subscription, the trial decides: it closes the business when its time is over.
// - A business born with the trial with a card has no access until a subscription exists (spec 35).
// - A business whose owner has not confirmed the email is closed until they do (spec 34).
// - A business with neither (the default one) is never closed.
import { Subscription } from './subscription';
import { effectiveStatus } from './subscription.rules';

/** `unverified`: the owner has not confirmed the email yet (spec 34). */
export type TenantAccess = 'open' | 'expired' | 'unverified' | 'needs_plan';

export function tenantAccessOf(
  tenant: {
    trialEndsAt: Date | null;
    emailVerifiedAt?: Date | null;
    requiresCard?: boolean;
  },
  subscription: Subscription | null,
  now: Date,
): TenantAccess {
  // `null` = waiting for the confirmation; absent = created before spec 34, confirmed by definition.
  if (tenant.emailVerifiedAt === null) return 'unverified';
  // Born with the trial with a card (spec 35): closed until the gateway authorizes a subscription.
  if (!subscription && tenant.requiresCard === true) return 'needs_plan';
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
