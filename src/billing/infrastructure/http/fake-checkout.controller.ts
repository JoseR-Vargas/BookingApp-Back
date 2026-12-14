// ===== PAGO SIMULADO (SOLO DESARROLLO) =====
// The page the fake gateway sends the owner to. It shows the plan and a button that pays: the
// backend signs the event with the secret and applies it, so the secret never leaves the server.
// This route exists only with PAYMENT_GATEWAY=fake outside production (see
// `fake-checkout.registration.ts`). The business is the one of the session the guard validated,
// never one named in the body.

import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AdminAuthGuard } from '../../../auth/admin-auth.guard';
import { Roles } from '../../../auth/infrastructure/http/roles.decorator';
import { HandlePaymentWebhookUseCase } from '../../application/use-cases/handle-payment-webhook.use-case';
import {
  PAYMENT_GATEWAY,
  PaymentGateway,
} from '../../../payments/application/ports/payment-gateway.port';
import {
  TENANT_CONTEXT,
  TenantContext,
} from '../../../shared/application/tenant-context.port';
import { FakePaymentGateway } from '../../../payments/infrastructure/fake/fake-payment.gateway';

interface FakeCheckoutBody {
  plan?: unknown;
}

@Controller('admin/subscription')
@UseGuards(AdminAuthGuard)
@Roles('owner')
export class FakeCheckoutController {
  constructor(
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    private readonly webhook: HandlePaymentWebhookUseCase,
    @Inject(TENANT_CONTEXT) private readonly tenants: TenantContext,
  ) {}

  @Post('fake-checkout')
  @HttpCode(200)
  async fakeCheckout(
    @Body() body: FakeCheckoutBody,
  ): Promise<{ ok: true; outcome: string }> {
    const gateway = this.gateway;
    if (!(gateway instanceof FakePaymentGateway)) {
      throw new Error(
        'The simulated payment is only available with the fake gateway.',
      );
    }
    const plan = typeof body?.plan === 'string' ? body.plan : '';
    // A `tenant` in the body is ignored on purpose: the business is the one of the session.
    const tenant = this.tenants.current().slug;
    if (!plan || !tenant) {
      throw new Error('The simulated payment needs the plan and the business.');
    }
    const event = {
      id: `fake_evt_${tenant}_${plan}_${Date.now()}`,
      type: 'payment.succeeded',
      tenantSlug: tenant,
      planId: plan,
      externalPaymentId: `fake_pay_${tenant}_${plan}`,
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    };
    const rawBody = JSON.stringify(event);
    const result = await this.webhook.execute({
      rawBody,
      signature: gateway.sign(rawBody),
    });
    return { ok: true, outcome: result.ok ? result.value.outcome : 'rejected' };
  }
}
