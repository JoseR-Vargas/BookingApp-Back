// ===== PAYMENTS: WHAT A GATEWAY SPEAKS =====
// The vocabulary of the payments module. It knows nothing about businesses, plans or bookings:
// whoever uses it puts its own facts in `metadata` and reads them back from the events.

/** What the owner is about to pay for. */
export interface CheckoutRequest {
  /** Unique id of the purchase in the caller's system. */
  reference: string;
  /** What the payer sees on the gateway's page. */
  description: string;
  /** Per period, in the main unit of the currency (UYU 190 = 190 pesos). */
  amount: number;
  /** ISO 4217 code, for example `UYU`. */
  currency: string;
  payerEmail?: string;
  /** Where the gateway sends the payer back after paying. */
  backUrl?: string;
  /** Caller's facts: they travel to the gateway and come back in the events. */
  metadata: Record<string, string>;
  /**
   * Days the payer uses it for free: the gateway takes the payment method now and charges the first
   * period after them (spec 35). Without it the first charge comes at once.
   */
  trialDays?: number;
}

export interface Checkout {
  /** The id the gateway gave to the payment (a subscription id for a recurring gateway). */
  externalPaymentId: string;
  /** Where the payer pays. */
  checkoutUrl: string;
}

/** The events every gateway is translated into. `ignored` is a valid event nobody needs. */
export const GATEWAY_EVENT_TYPES = [
  'payment.succeeded',
  'payment.failed',
  'subscription.trial_started',
  'subscription.canceled',
  'ignored',
] as const;

export type GatewayEventType = (typeof GATEWAY_EVENT_TYPES)[number];

export interface GatewayEvent {
  /** Stable id of this fact at the gateway: the caller uses it for idempotency. */
  id: string;
  /** Kept as received when it is not one of the known types. */
  type: string;
  /** What the caller put in the checkout. Empty for an `ignored` event. */
  metadata: Record<string, string>;
  externalPaymentId: string | null;
  /** End of the paid period, when the gateway says it. */
  currentPeriodEnd: Date | null;
}

/** What the gateway says now about a recurring payment (a subscription). */
export interface RecurringState {
  status: 'active' | 'paused' | 'canceled' | 'pending';
  /** What the caller put in the checkout; empty when the payment is not ours. */
  metadata: Record<string, string>;
  /** When the gateway charges next (the end of the period it covers). */
  nextPaymentDate: Date | null;
  /** How many periods the gateway already charged; null when it does not say. 0 = still in the free trial. */
  chargedCount: number | null;
}

/** What the HTTP edge knows about a webhook besides its body. */
export interface WebhookContext {
  /** Headers, lowercase names. */
  headers: Record<string, string | undefined>;
  /** Query string parameters. */
  query: Record<string, string | undefined>;
}

/** A gateway call failed or answered something unusable. The message never carries a secret. */
export class PaymentGatewayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PaymentGatewayError';
  }
}
