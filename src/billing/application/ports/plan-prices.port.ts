// ===== PORT: PRICES OF THE PLANS =====
// What each paid plan costs per month. The amounts are configuration, not code: they change
// without a deployment of the code (spec 29).
import { PlanId } from '../../domain/plans';

export interface PlanPrices {
  /** ISO 4217 code of the currency every price is in. */
  readonly currency: string;
  /** The price per month, or null when the plan has none configured. */
  priceOf(planId: PlanId): number | null;
}

export const PLAN_PRICES = Symbol('PLAN_PRICES');
