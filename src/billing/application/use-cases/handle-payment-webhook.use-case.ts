// ===== CASO DE USO: WEBHOOK DE LA PASARELA =====
// The public door of the gateway (spec 23): the signature is verified before
// anything else; the business comes from the event itself and the rest runs
// inside its scope.
import { Inject, Injectable } from '@nestjs/common';
import {
  TENANT_SCOPE,
  TenantScope,
} from '../../../shared/application/tenant-context.port';
import { Result, err, ok } from '../../../shared/domain/result';
import { TenantService } from '../../../tenancy/application/tenant.service';
import {
  InvalidPaymentEvent,
  InvalidWebhookSignature,
} from '../../domain/billing.errors';
import {
  PAYMENT_GATEWAY,
  EventParser,
  WebhookVerifier,
} from '../../../payments/application/ports/payment-gateway.port';
import { WebhookContext } from '../../../payments/domain/gateway.types';
import { toPaymentEvent } from '../../domain/payment-metadata';
import {
  ApplyPaymentEventUseCase,
  PaymentEventOutcome,
} from './apply-payment-event.use-case';

export interface WebhookCommand {
  /** The body exactly as received (the signature is over these bytes). */
  rawBody: string;
  signature: string | undefined;
  /** The headers and the query string: some gateways sign more than the body. */
  context?: WebhookContext;
}

@Injectable()
export class HandlePaymentWebhookUseCase {
  constructor(
    @Inject(PAYMENT_GATEWAY)
    private readonly gateway: WebhookVerifier & EventParser,
    private readonly tenants: TenantService,
    @Inject(TENANT_SCOPE) private readonly scope: TenantScope,
    private readonly apply: ApplyPaymentEventUseCase,
  ) {}

  async execute(
    command: WebhookCommand,
  ): Promise<Result<{ outcome: PaymentEventOutcome }>> {
    if (
      !this.gateway.verifySignature(
        command.rawBody,
        command.signature,
        command.context,
      )
    ) {
      return err(new InvalidWebhookSignature());
    }
    const received = await this.gateway.parseEvent(
      command.rawBody,
      command.context,
    );
    // A valid event nobody needs (another topic, a subscription that is not ours): acknowledged.
    if (received?.type === 'ignored') return ok({ outcome: 'ignored' });
    const event = received && toPaymentEvent(received);
    if (!event) {
      return err(
        new InvalidPaymentEvent(
          'El evento de pago no tiene el formato esperado.',
        ),
      );
    }
    const resolved = await this.tenants.resolve(event.tenantSlug);
    if (!resolved.ok) return resolved;
    const tenant = resolved.value;
    return this.scope.run(
      { id: tenant.id, slug: tenant.slug, isDefault: tenant.isDefault },
      () => this.apply.execute(event),
    );
  }
}
