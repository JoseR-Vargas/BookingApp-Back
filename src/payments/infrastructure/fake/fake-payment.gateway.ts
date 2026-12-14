// ===== ADAPTADOR DE PRUEBA DE LA PASARELA =====
// The gateway of development, e2e and tests (spec 23): deterministic and with
// no network. Its "checkout link" points to a local URL; its webhooks are
// signed with an HMAC-SHA256 (hex) of the raw body using
// `PAYMENT_WEBHOOK_SECRET`. A test "pays" by posting a signed event.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { PaymentGateway } from '../../application/ports/payment-gateway.port';
import {
  Checkout,
  CheckoutRequest,
  GatewayEvent,
  RecurringState,
} from '../../domain/gateway.types';

export interface FakePaymentGatewayConfig {
  /** The HMAC secret that signs and verifies the webhooks. */
  secret: string;
  /** The page the owner is sent to (the front's fake checkout). */
  checkoutBaseUrl: string;
}

/** The signature the fake gateway puts in `x-payment-signature`: hex HMAC-SHA256 of the raw body. */
export const signFakeWebhook = (secret: string, rawBody: string): string =>
  createHmac('sha256', secret).update(rawBody).digest('hex');

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

export class FakePaymentGateway implements PaymentGateway {
  /** What the application asked of the gateway after the checkout, for tests. */
  readonly calls: {
    action: 'cancelAtPeriodEnd' | 'resume';
    externalPaymentId: string;
  }[] = [];

  constructor(private readonly config: FakePaymentGatewayConfig) {}

  createCheckout(request: CheckoutRequest): Promise<Checkout> {
    // The fake page needs to know what is bought: the caller's facts go to its URL as they are.
    const { tenant = 'unknown', plan = 'unknown' } = request.metadata;
    const externalPaymentId = `fake_pay_${tenant}_${plan}`;
    const url = new URL(this.config.checkoutBaseUrl);
    url.searchParams.set('payment', externalPaymentId);
    for (const [key, value] of Object.entries(request.metadata)) {
      url.searchParams.set(key, value);
    }
    return Promise.resolve({ externalPaymentId, checkoutUrl: url.toString() });
  }

  /** The signature this gateway would send for `rawBody` (the simulated checkout pays with it). */
  sign(rawBody: string): string {
    return signFakeWebhook(this.config.secret, rawBody);
  }

  verifySignature(rawBody: string, signature: string | undefined): boolean {
    if (!signature) return false;
    const expected = Buffer.from(signFakeWebhook(this.config.secret, rawBody));
    const given = Buffer.from(signature);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  parseEvent(rawBody: string): GatewayEvent | null {
    let data: unknown;
    try {
      data = JSON.parse(rawBody);
    } catch {
      return null;
    }
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      return null;
    }
    const raw = data as Record<string, unknown>;
    const id = text(raw.id);
    const type = text(raw.type);
    const tenantSlug = text(raw.tenantSlug);
    if (!id || !type || !tenantSlug) return null;
    // The fake wire format names the business and the plan; they travel as metadata.
    const metadata: Record<string, string> = { tenant: tenantSlug };
    if (raw.planId !== undefined && raw.planId !== null) {
      const planId = text(raw.planId);
      if (!planId) return null;
      metadata.plan = planId;
    }
    let currentPeriodEnd: Date | null = null;
    if (raw.currentPeriodEnd !== undefined && raw.currentPeriodEnd !== null) {
      const parsed =
        typeof raw.currentPeriodEnd === 'string'
          ? new Date(raw.currentPeriodEnd)
          : null;
      if (!parsed || Number.isNaN(parsed.getTime())) return null;
      currentPeriodEnd = parsed;
    }
    return {
      id,
      type,
      metadata,
      externalPaymentId: text(raw.externalPaymentId),
      currentPeriodEnd,
    };
  }

  /** What the tests make the fake gateway answer about a payment (`statusOf`). */
  readonly states = new Map<string, RecurringState>();

  findSubscriptionOf(tenantSlug: string): Promise<string | null> {
    for (const [id, state] of this.states) {
      if (state.metadata.tenant === tenantSlug && state.status === 'active') {
        return Promise.resolve(id);
      }
    }
    return Promise.resolve(null);
  }

  statusOf(externalPaymentId: string): Promise<RecurringState> {
    const known = this.states.get(externalPaymentId);
    if (known) return Promise.resolve(known);
    // `fake_pay_<tenant>_<plan>`: the facts the fake checkout put in the id.
    const match = /^fake_pay_(.+)_([^_]+)$/.exec(externalPaymentId);
    const metadata: Record<string, string> = match
      ? { tenant: match[1], plan: match[2] }
      : {};
    return Promise.resolve({
      status: 'active',
      metadata,
      nextPaymentDate: null,
      chargedCount: null,
    });
  }

  cancelAtPeriodEnd(externalPaymentId: string): Promise<void> {
    this.calls.push({ action: 'cancelAtPeriodEnd', externalPaymentId });
    return Promise.resolve();
  }

  resume(externalPaymentId: string): Promise<void> {
    this.calls.push({ action: 'resume', externalPaymentId });
    return Promise.resolve();
  }
}
