// ===== CASO DE USO: CONTRATAR UN PLAN =====
// The owner asks for a plan; the gateway creates the payment and the answer is
// the link to pay (spec 23). Nothing is stored until the gateway confirms.
import { Inject, Injectable } from '@nestjs/common';
import {
  TENANT_CONTEXT,
  TenantContext,
} from '../../../shared/application/tenant-context.port';
import { Result, err, ok } from '../../../shared/domain/result';
import { InvalidPlan } from '../../domain/billing.errors';
import { isPlanId, planById } from '../../domain/plans';
import {
  PAYMENT_GATEWAY,
  CheckoutCreator,
} from '../../../payments/application/ports/payment-gateway.port';
import { checkoutMetadata } from '../../domain/payment-metadata';
import { CHECKOUT_RETURN, CheckoutReturn } from '../ports/checkout-return.port';
import { PLAN_PRICES, PlanPrices } from '../ports/plan-prices.port';
import {
  SUBSCRIPTION_READER,
  SubscriptionReader,
} from '../ports/subscription.repository';
import { TenantService } from '../../../tenancy/application/tenant.service';
import { TRIAL_DAYS } from '../../../tenancy/domain/trial.rules';

export interface StartCheckoutOutcome {
  checkoutUrl: string;
  externalPaymentId: string;
}

@Injectable()
export class StartCheckoutUseCase {
  constructor(
    @Inject(PAYMENT_GATEWAY) private readonly gateway: CheckoutCreator,
    @Inject(TENANT_CONTEXT) private readonly context: TenantContext,
    @Inject(PLAN_PRICES) private readonly prices: PlanPrices,
    @Inject(CHECKOUT_RETURN) private readonly checkoutReturn: CheckoutReturn,
    @Inject(SUBSCRIPTION_READER)
    private readonly subscriptions: SubscriptionReader,
    private readonly tenants: TenantService,
  ) {}

  async execute(command: {
    planId: unknown;
    /** The email of the owner who pays: the gateway asks for it. */
    payerEmail?: string;
  }): Promise<Result<StartCheckoutOutcome>> {
    if (!isPlanId(command.planId)) {
      return err(new InvalidPlan('El plan elegido no existe.'));
    }
    if (command.planId === 'gratis') {
      return err(
        new InvalidPlan(
          `El plan ${planById('gratis').name} no requiere pago: elige un plan de pago.`,
        ),
      );
    }
    const tenant = this.context.current();
    const plan = planById(command.planId);
    const trialDays = await this.trialDays(tenant.slug);
    const checkout = await this.gateway.createCheckout({
      reference: `${tenant.slug}:${plan.id}`,
      description: `Plan ${plan.name} de BookingApp (${tenant.slug})`,
      // A gateway that does not charge (the fake one) needs no price; the real one checks them at startup.
      amount: this.prices.priceOf(plan.id) ?? 0,
      currency: this.prices.currency,
      payerEmail: command.payerEmail,
      backUrl: this.checkoutReturn.backUrl(tenant),
      metadata: checkoutMetadata(tenant.slug, plan.id),
      ...(trialDays > 0 ? { trialDays } : {}),
    });
    return ok(checkout);
  }

  /**
   * The days of free trial the gateway gives (spec 35): only a business born with the trial with a
   * card, and only once: it had no subscription before.
   */
  private async trialDays(slug: string): Promise<number> {
    const resolved = await this.tenants.resolve(slug);
    if (!resolved.ok || resolved.value.requiresCard !== true) return 0;
    return (await this.subscriptions.find()) === null ? TRIAL_DAYS : 0;
  }
}
