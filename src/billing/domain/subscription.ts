// ===== SUSCRIPCIÓN =====
import { PlanId } from './plans';

export const SUBSCRIPTION_STATUSES = [
  'trialing',
  'active',
  'past_due',
  'canceled',
] as const;

export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/** The resumes a subscription is born with: cancel, resume once, and the next time the administrator decides. */
export const DEFAULT_RESUMES = 1;

/** The resumes the owner still has. */
export const resumesLeftOf = (subscription: Subscription): number =>
  subscription.resumesLeft ?? DEFAULT_RESUMES;

/** The subscription of the business in force (one per business). */
export interface Subscription {
  planId: PlanId;
  status: SubscriptionStatus;
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
  /** The id the payment gateway gave to the payment; null when none. */
  externalPaymentId: string | null;
  /**
   * How many times the owner can still undo a cancellation (spec 36). Absent in what was stored before the
   * limit existed: it counts as `DEFAULT_RESUMES`. The administrator of the system can add one.
   */
  resumesLeft?: number;
  createdAt: Date;
  updatedAt: Date;
}
