// ===== PAYMENTS: THE GATEWAY PORTS =====
// Four small ports (interface segregation); a gateway adapter implements all of them through
// `PaymentGateway`, and each use case asks only for the one it needs. Which adapter runs is a
// deployment decision (`PAYMENT_GATEWAY`): the use cases do not depend on it.
import {
  Checkout,
  CheckoutRequest,
  GatewayEvent,
  RecurringState,
  WebhookContext,
} from '../../domain/gateway.types';

/** Starts a payment and answers where the payer pays. */
export interface CheckoutCreator {
  createCheckout(request: CheckoutRequest): Promise<Checkout>;
}

/** Proves that a webhook came from the gateway. */
export interface WebhookVerifier {
  /** Whether `signature` proves that `rawBody` (and the context) came from the gateway. */
  verifySignature(
    rawBody: string,
    signature: string | undefined,
    context?: WebhookContext,
  ): boolean;
}

/** Understands a verified webhook. */
export interface EventParser {
  /**
   * The event of a body whose signature was verified; null when it is not understood.
   * A gateway that has to ask the gateway for the facts answers a promise.
   */
  parseEvent(
    rawBody: string,
    context?: WebhookContext,
  ): GatewayEvent | null | Promise<GatewayEvent | null>;
}

/** Starts and stops the charging of a recurring payment. */
export interface RecurringController {
  /** Tells the gateway not to charge the next period. */
  cancelAtPeriodEnd(externalPaymentId: string): Promise<void>;
  /** Tells the gateway to keep charging. */
  resume(externalPaymentId: string): Promise<void>;
  /** What the gateway says now about the payment: the daily check reads it (spec 31). */
  statusOf(externalPaymentId: string): Promise<RecurringState>;
  /** The authorized subscription made for a business, when its owner paid and nobody told us the id; null if none. */
  findSubscriptionOf(tenantSlug: string): Promise<string | null>;
}

export interface PaymentGateway
  extends CheckoutCreator,
    WebhookVerifier,
    EventParser,
    RecurringController {}

export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');
