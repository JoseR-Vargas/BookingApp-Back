// ===== WHAT BILLING PUTS IN A PAYMENT, AND READS BACK =====
// The payments module knows nothing about plans: billing sends its facts as metadata and
// translates the events of the gateway into its own `PaymentEvent`.
import { GatewayEvent } from '../../payments/domain/gateway.types';
import { PaymentEvent } from './payment-event';
import { PlanId, isPlanId } from './plans';

export const METADATA_TENANT = 'tenant';
export const METADATA_PLAN = 'plan';

/** The facts of a purchase: whose it is and which plan. */
export function checkoutMetadata(
  tenantSlug: string,
  planId: PlanId,
): Record<string, string> {
  return { [METADATA_TENANT]: tenantSlug, [METADATA_PLAN]: planId };
}

/** The billing event of a gateway event; null when it does not name a business or names a bad plan. */
export function toPaymentEvent(event: GatewayEvent): PaymentEvent | null {
  const tenantSlug = event.metadata[METADATA_TENANT];
  if (!tenantSlug) return null;
  const plan = event.metadata[METADATA_PLAN];
  let planId: PlanId | null = null;
  if (plan !== undefined) {
    if (!isPlanId(plan)) return null;
    planId = plan;
  }
  return {
    id: event.id,
    type: event.type,
    tenantSlug,
    planId,
    externalPaymentId: event.externalPaymentId,
    currentPeriodEnd: event.currentPeriodEnd,
  };
}
