// ===== PORT: A CHARGE FAILED =====
// Tells the people of the business that their plan could not be charged (spec 31). It runs inside the
// scope of the business. How they are told (an email today) is the adapter's.
import { PlanId } from '../../domain/plans';

export interface PaymentFailureNotifier {
  notify(failure: { planId: PlanId }): Promise<void>;
}

export const PAYMENT_FAILURE_NOTIFIER = Symbol('PAYMENT_FAILURE_NOTIFIER');
