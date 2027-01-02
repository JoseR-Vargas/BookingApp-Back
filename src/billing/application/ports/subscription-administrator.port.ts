// ===== PUERTO: ADMINISTRACIÓN DE SUSCRIPCIONES =====
// A manual change of the plan, made by the owner of the system without the
// payment gateway (spec 25). It is not a payment: it never asks the gateway
// and it never charges anybody.

import { PlanId } from '../../domain/plans';

/** What a manual change of the plan did. */
export interface ManualPlanChange {
  /** The plan before the change; null when the business had no subscription. */
  previousPlanId: PlanId | null;
  /** The plan after the change. */
  planId: PlanId;
}

export interface SubscriptionAdministrator {
  /**
   * Gives the business one more resume of its cancellation (spec 36) and answers how many it has now; null
   * when it has no subscription.
   */
  grantResume(tenantId: string): Promise<number | null>;
  /**
   * Moves the end of the free trial of a business: the period of its subscription decides the access
   * (spec 33). Only a trial with nothing behind it moves; a paid one, or one the gateway will charge,
   * follows the gateway.
   */
  moveTrialEnd(tenantId: string, endsAt: Date, now: Date): Promise<void>;
  /** Applies a manual change of the plan of a business and answers what changed. */
  changePlan(
    tenantId: string,
    planId: PlanId,
    now: Date,
  ): Promise<ManualPlanChange>;
}

export const SUBSCRIPTION_ADMINISTRATOR = Symbol('SUBSCRIPTION_ADMINISTRATOR');
