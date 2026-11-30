// ===== CASO DE USO: APLICAR UN EVENTO DE LA PASARELA =====
// The common path of everything the gateway tells us, whether it came by webhook or was read by the
// daily check (spec 31): translate it, find the business it names and apply it inside that business.
import { Inject, Injectable } from '@nestjs/common';
import {
  TENANT_SCOPE,
  TenantScope,
} from '../../../shared/application/tenant-context.port';
import { Result, err, ok } from '../../../shared/domain/result';
import { TenantService } from '../../../tenancy/application/tenant.service';
import { GatewayEvent } from '../../../payments/domain/gateway.types';
import { InvalidPaymentEvent } from '../../domain/billing.errors';
import { toPaymentEvent } from '../../domain/payment-metadata';
import {
  ApplyPaymentEventUseCase,
  PaymentEventOutcome,
} from './apply-payment-event.use-case';

@Injectable()
export class ApplyGatewayEventUseCase {
  constructor(
    private readonly tenants: TenantService,
    @Inject(TENANT_SCOPE) private readonly scope: TenantScope,
    private readonly apply: ApplyPaymentEventUseCase,
  ) {}

  async execute(
    received: GatewayEvent | null,
  ): Promise<Result<{ outcome: PaymentEventOutcome }>> {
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
