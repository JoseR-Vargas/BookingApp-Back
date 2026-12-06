// ===== CASO DE USO: CONFIRMAR EL PAGO AL VOLVER DE LA PASARELA =====
// The owner comes back from the payment page with the id of the subscription it just made (spec 35). Waiting
// for the notice of the gateway is not enough: it may be late, or not arrive. So the gateway is asked
// directly, and what it says is applied through the same path as a notice (idempotent). It runs INSIDE the
// scope of the business of the owner, and only accepts a subscription made for that business.
import { Inject, Injectable } from '@nestjs/common';
import {
  PAYMENT_GATEWAY,
  RecurringController,
} from '../../../payments/application/ports/payment-gateway.port';
import {
  GatewayEvent,
  RecurringState,
} from '../../../payments/domain/gateway.types';
import {
  TENANT_CONTEXT,
  TenantContext,
} from '../../../shared/application/tenant-context.port';
import { Result, err, ok } from '../../../shared/domain/result';
import {
  ForeignSubscription,
  GatewayUnavailable,
  InvalidPaymentEvent,
} from '../../domain/billing.errors';
import { ApplyGatewayEventUseCase } from './apply-gateway-event.use-case';

/** What a gateway uses as an id of a subscription: letters, digits, dashes and underscores. */
const SUBSCRIPTION_ID = /^[A-Za-z0-9_-]{1,64}$/;

@Injectable()
export class ConfirmCheckoutUseCase {
  constructor(
    @Inject(PAYMENT_GATEWAY) private readonly gateway: RecurringController,
    @Inject(TENANT_CONTEXT) private readonly context: TenantContext,
    private readonly applyGateway: ApplyGatewayEventUseCase,
  ) {}

  /** `confirmed: false` = the gateway has not authorized it (yet): nothing changed. */
  async execute(
    subscriptionId: unknown,
  ): Promise<Result<{ confirmed: boolean }>> {
    if (
      subscriptionId !== undefined &&
      subscriptionId !== null &&
      (typeof subscriptionId !== 'string' ||
        !SUBSCRIPTION_ID.test(subscriptionId))
    ) {
      return err(
        new InvalidPaymentEvent(
          'El identificador de la suscripción no es válido.',
        ),
      );
    }
    let state: RecurringState;
    let id: string | null;
    try {
      // No id (the owner did not come back through the address with it): the gateway is asked which
      // authorized subscription was made for this business.
      id =
        typeof subscriptionId === 'string'
          ? subscriptionId
          : await this.gateway.findSubscriptionOf(this.context.current().slug);
      if (!id) return ok({ confirmed: false });
      state = await this.gateway.statusOf(id);
    } catch {
      // Whatever the gateway failed with, the owner can try again in a moment.
      return err(new GatewayUnavailable());
    }
    // Only a subscription made for THIS business: whoever holds an id cannot activate another one.
    if (state.metadata.tenant !== this.context.current().slug) {
      return err(new ForeignSubscription());
    }
    if (state.status !== 'active') return ok({ confirmed: false });

    const event: GatewayEvent = {
      id: `confirm:${id}:${state.nextPaymentDate?.toISOString() ?? ''}`,
      // Nothing charged yet: the free trial started. Otherwise it is a payment.
      type:
        state.chargedCount === 0
          ? 'subscription.trial_started'
          : 'payment.succeeded',
      metadata: state.metadata,
      externalPaymentId: id,
      currentPeriodEnd: state.nextPaymentDate,
    };
    const applied = await this.applyGateway.execute(event);
    if (!applied.ok) return applied;
    return ok({ confirmed: true });
  }
}
