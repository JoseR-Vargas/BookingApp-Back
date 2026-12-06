import { PlanPrices } from '../../application/ports/plan-prices.port';
import { PlanStatus } from '../../domain/plan-status';
import { PLANS, PlanId, PlanLimits } from '../../domain/plans';
import { SubscriptionStatus } from '../../domain/subscription';

/** What the API shows of the plan of a business (spec 23). */
export interface PublicPlan {
  planId: PlanId;
  status: SubscriptionStatus;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  /** How many times the owner can still undo a cancellation (spec 36); 0 = contact the administrator. */
  resumesLeft: number;
  /** The gateway charges by itself (spec 35). */
  autoRenew: boolean;
  limits: PlanLimits;
  usage: {
    professionals: number;
    locations: number;
    bookingsThisMonth: number;
  };
}

export const toPublicPlan = (plan: PlanStatus): PublicPlan => ({
  planId: plan.planId,
  status: plan.status,
  currentPeriodEnd: plan.currentPeriodEnd.toISOString(),
  cancelAtPeriodEnd: plan.cancelAtPeriodEnd,
  resumesLeft: plan.resumesLeft,
  autoRenew: plan.autoRenew,
  limits: plan.limits,
  usage: plan.usage,
});

/** A plan of the catalog, for the comparison of plans. */
export interface PublicPlanCatalogEntry {
  id: PlanId;
  name: string;
  limits: PlanLimits;
  /** What it costs per month; null for the free plan and for a plan with no price configured. */
  price: { amount: number; currency: string } | null;
}

/** Every plan, from the smallest to the biggest. */
export const publicPlanCatalog = (
  prices: PlanPrices,
): PublicPlanCatalogEntry[] =>
  PLANS.map((plan) => {
    const amount = prices.priceOf(plan.id);
    return {
      id: plan.id,
      name: plan.name,
      limits: plan.limits,
      price: amount === null ? null : { amount, currency: prices.currency },
    };
  });
