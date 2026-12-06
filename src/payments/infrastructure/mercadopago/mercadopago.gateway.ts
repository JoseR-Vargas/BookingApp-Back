// ===== MERCADO PAGO ADAPTER =====
// Recurring subscriptions ("preapproval") of Mercado Pago, behind the payment gateway ports.
// API reference: https://www.mercadopago.com.uy/developers/es/reference/online-payments/subscriptions/
//
// - createCheckout: POST /preapproval_plan -> `init_point` where the payer subscribes with ANY account
//   of Mercado Pago (spec 35). A subscription created with `/preapproval` is tied to the `payer_email`
//   we send, and Mercado Pago refuses a payer who logs in with another email: a customer would have to
//   know which email to sign up with. A plan ties nothing to a person. The plan keeps our
//   `external_reference`, and the subscription made from it points to the plan, so the notices find
//   the business through `preapproval_plan_id`.
// - webhooks: signed (see mercadopago-signature.ts). The body only says WHAT changed (a topic and
//   an id); the facts (status, who, until when) are read from the API, never trusted from the body.
// - cancelAtPeriodEnd/resume: pause / authorize the subscription. A `cancelled` subscription of
//   Mercado Pago cannot be reactivated, a `paused` one can.
import { HttpPort, HttpResponse } from '../../application/ports/http.port';
import { PaymentGateway } from '../../application/ports/payment-gateway.port';
import {
  Checkout,
  CheckoutRequest,
  GatewayEvent,
  PaymentGatewayError,
  RecurringState,
  WebhookContext,
} from '../../domain/gateway.types';
import {
  DEFAULT_SIGNATURE_TOLERANCE_MS,
  verifyMercadoPagoSignature,
} from './mercadopago-signature';

export const MERCADOPAGO_API = 'https://api.mercadopago.com';

export interface MercadoPagoConfig {
  accessToken: string;
  /** The secret of the application (Webhooks section of "Tus integraciones"). */
  webhookSecret: string;
  /** Where Mercado Pago sends the notifications, when it is not set in the application. */
  notificationUrl?: string;
  http: HttpPort;
  now?: () => number;
  signatureToleranceMs?: number;
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== ''
    ? value
    : typeof value === 'number'
      ? String(value)
      : null;

const ignored = (id: string): GatewayEvent => ({
  id,
  type: 'ignored',
  metadata: {},
  externalPaymentId: null,
  currentPeriodEnd: null,
});

/** What a notice is about is not there (HTTP 404): retrying the notice will not change it. */
class NotFoundAtGateway extends PaymentGatewayError {}

export class MercadoPagoGateway implements PaymentGateway {
  private readonly now: () => number;

  constructor(private readonly config: MercadoPagoConfig) {
    this.now = config.now ?? Date.now;
  }

  async createCheckout(request: CheckoutRequest): Promise<Checkout> {
    const body: Record<string, unknown> = {
      reason: request.description,
      // The caller's facts: the subscription made from this plan is found through them.
      external_reference: new URLSearchParams(request.metadata).toString(),
      auto_recurring: {
        frequency: 1,
        frequency_type: 'months',
        transaction_amount: request.amount,
        currency_id: request.currency,
        ...(request.trialDays && request.trialDays > 0
          ? {
              free_trial: {
                frequency: request.trialDays,
                frequency_type: 'days',
              },
            }
          : {}),
      },
    };
    // No `payer_email` on purpose: whoever pays chooses the account (spec 35).
    if (request.backUrl) body.back_url = request.backUrl;
    if (this.config.notificationUrl) {
      body.notification_url = this.config.notificationUrl;
    }
    const created = await this.call('POST', '/preapproval_plan', body);
    const data = asRecord(created.body);
    const id = data && text(data.id);
    const checkoutUrl = data && text(data.init_point);
    if (created.status >= 300 || !id || !checkoutUrl) {
      throw new PaymentGatewayError(
        `Mercado Pago did not create the plan of the subscription (HTTP ${created.status}).`,
      );
    }
    return { externalPaymentId: id, checkoutUrl };
  }

  verifySignature(
    rawBody: string,
    signature: string | undefined,
    context?: WebhookContext,
  ): boolean {
    return verifyMercadoPagoSignature({
      secret: this.config.webhookSecret,
      signatureHeader: signature,
      requestId: context?.headers['x-request-id'],
      dataId: context?.query['data.id'] ?? this.dataIdOf(rawBody),
      nowMs: this.now(),
      toleranceMs:
        this.config.signatureToleranceMs ?? DEFAULT_SIGNATURE_TOLERANCE_MS,
    });
  }

  async parseEvent(
    rawBody: string,
    context?: WebhookContext,
  ): Promise<GatewayEvent | null> {
    const body = this.noticeOf(rawBody);
    if (!body) return null;
    // The id that was SIGNED is the one of the query string: that is the one we look up, so a
    // captured signature cannot be paired with another id in the body.
    const signedId = context?.query['data.id'];
    const notice = signedId ? { ...body, dataId: signedId } : body;
    try {
      switch (notice.topic) {
        case 'subscription_preapproval':
          return await this.fromPreapproval(notice.dataId);
        case 'subscription_authorized_payment':
          return await this.fromAuthorizedPayment(notice.dataId);
        default:
          // Valid, signed, and nobody needs it: acknowledge it so Mercado Pago stops retrying.
          return ignored(`mp:${notice.topic}:${notice.dataId}`);
      }
    } catch (error) {
      // Mercado Pago does not know what the notice is about (a simulation, a deleted subscription):
      // retrying will never change that, so it is acknowledged. Any other failure is retried.
      if (error instanceof NotFoundAtGateway) {
        return ignored(`mp:${notice.topic}:${notice.dataId}:unknown`);
      }
      throw error;
    }
  }

  /**
   * Stops the charging. Never trusted: the state is read before (a second click on an already stopped
   * subscription is not an error, Mercado Pago refuses to modify a paused one) and after (a "yes" that
   * leaves the subscription charging would cost the owner money). A cancelled subscription is stopped too.
   */
  async cancelAtPeriodEnd(externalPaymentId: string): Promise<void> {
    const stopped = ['paused', 'cancelled'];
    if (stopped.includes(await this.statusOf_(externalPaymentId))) return;
    await this.setStatus(externalPaymentId, 'paused');
    const after = await this.statusOf_(externalPaymentId);
    if (!stopped.includes(after)) {
      throw new PaymentGatewayError(
        `Mercado Pago did not stop the subscription: it is still "${after}".`,
      );
    }
  }

  async resume(externalPaymentId: string): Promise<void> {
    if ((await this.statusOf_(externalPaymentId)) === 'authorized') return;
    await this.setStatus(externalPaymentId, 'authorized');
    const after = await this.statusOf_(externalPaymentId);
    if (after !== 'authorized') {
      throw new PaymentGatewayError(
        `Mercado Pago did not resume the subscription: it is "${after}".`,
      );
    }
  }

  /** The raw state Mercado Pago holds for a subscription (`authorized`, `paused`, `cancelled`...). */
  private async statusOf_(id: string): Promise<string> {
    return text((await this.getPreapproval(id)).status) ?? 'unknown';
  }

  /**
   * The owner paid but we were not told which subscription is theirs (no notice, no id in the return
   * address): the authorized subscriptions of the account are read, newest first, and the one made for
   * this business is the one whose reference, or whose plan's reference, names it.
   */
  async findSubscriptionOf(tenantSlug: string): Promise<string | null> {
    const answer = await this.call(
      'GET',
      '/preapproval/search?status=authorized&sort=date_created:desc&limit=50',
    );
    const data = asRecord(answer.body);
    if (answer.status >= 300 || !data || !Array.isArray(data.results)) {
      throw new PaymentGatewayError(
        `Mercado Pago did not answer the search of subscriptions (HTTP ${answer.status}).`,
      );
    }
    for (const item of data.results as unknown[]) {
      const preapproval = asRecord(item);
      const id = preapproval && text(preapproval.id);
      if (!preapproval || !id) continue;
      const metadata = await this.metadataOf(preapproval).catch(() => null);
      if (metadata?.tenant === tenantSlug) return id;
    }
    return null;
  }

  async statusOf(externalPaymentId: string): Promise<RecurringState> {
    const preapproval = await this.getPreapproval(externalPaymentId);
    const status = text(preapproval.status);
    return {
      status:
        status === 'authorized'
          ? 'active'
          : status === 'cancelled'
            ? 'canceled'
            : status === 'paused'
              ? 'paused'
              : 'pending',
      metadata: (await this.metadataOf(preapproval)) ?? {},
      nextPaymentDate: this.dateOf(text(preapproval.next_payment_date)),
      chargedCount: this.chargedCountOf(preapproval),
    };
  }

  // ----- the subscription changed -----
  private async fromPreapproval(id: string): Promise<GatewayEvent> {
    const preapproval = await this.getPreapproval(id);
    const status = text(preapproval.status);
    const metadata = await this.metadataOf(preapproval);
    if (!metadata) return ignored(`mp:preapproval:${id}:foreign`);
    const nextPayment = text(preapproval.next_payment_date);
    switch (status) {
      case 'authorized':
        return {
          id: `mp:preapproval:${id}:authorized:${nextPayment ?? ''}`,
          // Authorized and nothing charged yet: the payer is in the free trial (spec 35) and the first
          // charge is on `next_payment_date`. Otherwise it is a payment.
          type: this.chargedNothing(preapproval)
            ? 'subscription.trial_started'
            : 'payment.succeeded',
          metadata,
          externalPaymentId: id,
          currentPeriodEnd: this.dateOf(nextPayment),
        };
      case 'cancelled':
        return {
          id: `mp:preapproval:${id}:cancelled`,
          type: 'subscription.canceled',
          metadata,
          externalPaymentId: id,
          currentPeriodEnd: null,
        };
      default:
        // `pending` (not authorized yet) and `paused` (we pause it to stop the next charge, and the
        // owner keeps what was paid) change nothing.
        return ignored(`mp:preapproval:${id}:${status ?? 'unknown'}`);
    }
  }

  // ----- a charge of the subscription -----
  private async fromAuthorizedPayment(id: string): Promise<GatewayEvent> {
    const invoice = await this.get(
      `/authorized_payments/${encodeURIComponent(id)}`,
    );
    const preapprovalId = text(invoice.preapproval_id);
    const payment = asRecord(invoice.payment);
    const paymentStatus = payment && text(payment.status);
    if (!preapprovalId || !paymentStatus) {
      return ignored(`mp:authpay:${id}:${paymentStatus ?? 'unpaid'}`);
    }
    const kind =
      paymentStatus === 'approved'
        ? 'payment.succeeded'
        : paymentStatus === 'rejected'
          ? 'payment.failed'
          : null;
    if (!kind) return ignored(`mp:authpay:${id}:${paymentStatus}`);
    const preapproval = await this.getPreapproval(preapprovalId);
    const metadata = await this.metadataOf(preapproval);
    if (!metadata) return ignored(`mp:authpay:${id}:foreign`);
    return {
      id: `mp:authpay:${id}:${paymentStatus}`,
      type: kind,
      metadata,
      externalPaymentId: preapprovalId,
      currentPeriodEnd: this.dateOf(text(preapproval.next_payment_date)),
    };
  }

  // ----- helpers -----
  private async setStatus(id: string, status: string): Promise<void> {
    const answer = await this.call(
      'PUT',
      `/preapproval/${encodeURIComponent(id)}`,
      { status },
    );
    if (answer.status >= 300) {
      throw new PaymentGatewayError(
        `Mercado Pago did not change the subscription (HTTP ${answer.status}).`,
      );
    }
  }

  private getPreapproval(id: string): Promise<Record<string, unknown>> {
    return this.get(`/preapproval/${encodeURIComponent(id)}`);
  }

  private async get(path: string): Promise<Record<string, unknown>> {
    const answer = await this.call('GET', path);
    const data = asRecord(answer.body);
    if (answer.status === 404) {
      throw new NotFoundAtGateway(
        `Mercado Pago does not know ${path.split('/')[1]} (HTTP 404).`,
      );
    }
    if (answer.status >= 300 || !data) {
      throw new PaymentGatewayError(
        `Mercado Pago did not answer ${path.split('/')[1]} (HTTP ${answer.status}).`,
      );
    }
    return data;
  }

  private call(
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    body?: unknown,
  ): Promise<HttpResponse> {
    return this.config.http.request({
      method,
      url: `${MERCADOPAGO_API}${path}`,
      headers: { Authorization: `Bearer ${this.config.accessToken}` },
      body,
    });
  }

  private noticeOf(rawBody: string): { topic: string; dataId: string } | null {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return null;
    }
    const root = asRecord(parsed);
    const data = root && asRecord(root.data);
    const topic = root && (text(root.type) ?? text(root.topic));
    const dataId = data && text(data.id);
    return topic && dataId ? { topic, dataId } : null;
  }

  private dataIdOf(rawBody: string): string | undefined {
    return this.noticeOf(rawBody)?.dataId;
  }

  /**
   * What the caller put in the checkout, or null when this subscription is not ours. A subscription
   * made from one of our plans carries no reference of its own: it is read from the plan.
   */
  private async metadataOf(
    preapproval: Record<string, unknown>,
  ): Promise<Record<string, string> | null> {
    const own = this.parseReference(text(preapproval.external_reference));
    if (own) return own;
    const planId = text(preapproval.preapproval_plan_id);
    if (!planId) return null;
    const plan = await this.call(
      'GET',
      `/preapproval_plan/${encodeURIComponent(planId)}`,
    );
    const data = asRecord(plan.body);
    if (plan.status >= 300 || !data) return null;
    return this.parseReference(text(data.external_reference));
  }

  private parseReference(
    reference: string | null,
  ): Record<string, string> | null {
    if (!reference) return null;
    const metadata = Object.fromEntries(new URLSearchParams(reference));
    return Object.keys(metadata).length > 0 ? metadata : null;
  }

  /** `summarized.charged_quantity`, or null when the gateway sends no summary. */
  private chargedCountOf(preapproval: Record<string, unknown>): number | null {
    const summary = asRecord(preapproval.summarized);
    if (summary === null) return null;
    const count = Number(summary.charged_quantity);
    return Number.isFinite(count) ? count : null;
  }

  /** The gateway says so: nothing charged yet. Without a summary it is not assumed. */
  private chargedNothing(preapproval: Record<string, unknown>): boolean {
    return this.chargedCountOf(preapproval) === 0;
  }

  private dateOf(value: string | null): Date | null {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
}
