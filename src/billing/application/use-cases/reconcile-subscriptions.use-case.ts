// ===== CASO DE USO: REVISIÓN DIARIA DE SUSCRIPCIONES =====
// A lost notice must not leave a business with the wrong plan (spec 31). Once a day the system asks
// the gateway about the subscriptions that end soon or already ended and applies what it finds
// through the same path as a webhook (idempotent: running it twice changes nothing).
import { Inject, Injectable } from '@nestjs/common';
import { RecurringController } from '../../../payments/application/ports/payment-gateway.port';
import { PAYMENT_GATEWAY } from '../../../payments/application/ports/payment-gateway.port';
import {
  GatewayEvent,
  RecurringState,
} from '../../../payments/domain/gateway.types';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import { Subscription } from '../../domain/subscription';
import {
  SUBSCRIPTION_DIRECTORY,
  SubscriptionDirectory,
} from '../ports/subscription-directory.port';
import { ApplyGatewayEventUseCase } from './apply-gateway-event.use-case';

/** One run fits in the time limit of a serverless function: the most overdue go first. */
export const RECONCILE_BATCH = 25;
/** Subscriptions that end within this many days are looked at before they are late. */
const LOOK_AHEAD_MS = 2 * 24 * 60 * 60 * 1000;

export interface ReconcileReport {
  checked: number;
  changed: number;
  failed: number;
  /** Why the first ones failed (never more than 5), so the log of the job says it. */
  errors: string[];
}

@Injectable()
export class ReconcileSubscriptionsUseCase {
  constructor(
    @Inject(SUBSCRIPTION_DIRECTORY)
    private readonly directory: SubscriptionDirectory,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: RecurringController,
    private readonly applyGateway: ApplyGatewayEventUseCase,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(): Promise<ReconcileReport> {
    const horizon = this.clock.now().getTime() + LOOK_AHEAD_MS;
    const all = (await this.directory.list()).map((row) => row.subscription);
    const due = all
      .filter(
        (subscription) =>
          subscription.status !== 'canceled' &&
          subscription.externalPaymentId !== null &&
          subscription.currentPeriodEnd.getTime() <= horizon,
      )
      .sort(
        (a, b) => a.currentPeriodEnd.getTime() - b.currentPeriodEnd.getTime(),
      )
      .slice(0, RECONCILE_BATCH);

    const report: ReconcileReport = {
      checked: due.length,
      changed: 0,
      failed: 0,
      errors: [],
    };
    await this.checkCancellations(all, report);
    for (const subscription of due) {
      try {
        const event = await this.eventFor(subscription);
        if (!event) continue;
        const result = await this.applyGateway.execute(event);
        if (result.ok && result.value.outcome === 'processed') report.changed++;
      } catch (error) {
        // One failing subscription must not stop the others; the next run tries it again.
        report.failed++;
        if (report.errors.length < 5) {
          report.errors.push(
            error instanceof Error ? error.message : 'unknown error',
          );
        }
      }
    }
    return report;
  }

  /**
   * What the owner cancelled must not keep charging (spec 35): when we say "cancelled" and the gateway still
   * charges, the gateway is asked again to stop. The owner is never charged for what they cancelled.
   */
  private async checkCancellations(
    all: Subscription[],
    report: ReconcileReport,
  ): Promise<void> {
    const pending = all
      .filter(
        (s) =>
          s.cancelAtPeriodEnd &&
          s.status !== 'canceled' &&
          s.externalPaymentId !== null,
      )
      .slice(0, RECONCILE_BATCH);
    report.checked += pending.length;
    for (const subscription of pending) {
      const id = subscription.externalPaymentId as string;
      try {
        const state = await this.gateway.statusOf(id);
        if (state.status !== 'active') continue;
        await this.gateway.cancelAtPeriodEnd(id);
        report.changed++;
      } catch (error) {
        report.failed++;
        if (report.errors.length < 5) {
          report.errors.push(
            error instanceof Error ? error.message : 'unknown error',
          );
        }
      }
    }
  }

  /** What the gateway says that the subscription does not know yet; null when there is nothing new. */
  private async eventFor(
    subscription: Subscription,
  ): Promise<GatewayEvent | null> {
    const id = subscription.externalPaymentId as string;
    const state: RecurringState = await this.gateway.statusOf(id);
    if (!state.metadata.tenant) return null;
    if (state.status === 'canceled') {
      return {
        id: `reconcile:${id}:canceled`,
        type: 'subscription.canceled',
        metadata: state.metadata,
        externalPaymentId: id,
        currentPeriodEnd: null,
      };
    }
    if (
      state.status === 'active' &&
      state.nextPaymentDate &&
      state.nextPaymentDate.getTime() > subscription.currentPeriodEnd.getTime()
    ) {
      return {
        id: `reconcile:${id}:active:${state.nextPaymentDate.toISOString()}`,
        type: 'payment.succeeded',
        metadata: state.metadata,
        externalPaymentId: id,
        currentPeriodEnd: state.nextPaymentDate,
      };
    }
    return null;
  }
}
