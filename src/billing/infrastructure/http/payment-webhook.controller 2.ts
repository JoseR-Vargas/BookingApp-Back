import {
  Controller,
  Headers,
  HttpCode,
  Logger,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { respond } from '../../../shared/infrastructure/http/respond';
import { HandlePaymentWebhookUseCase } from '../../application/use-cases/handle-payment-webhook.use-case';
import { PaymentEventOutcome } from '../../application/use-cases/apply-payment-event.use-case';
import { InvalidWebhookSignature } from '../../domain/billing.errors';

/** The header that carries the signature of the body (the fake gateway). */
export const PAYMENT_SIGNATURE_HEADER = 'x-payment-signature';
/** The header Mercado Pago signs its notifications in. */
export const MERCADOPAGO_SIGNATURE_HEADER = 'x-signature';

/** A header or query value as one string (the first one when it is repeated). */
const single = (value: unknown): string | undefined => {
  const first: unknown = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' ? first : undefined;
};

/**
 * The public door of the payment gateway (spec 23): no guard and no
 * `X-Tenant` (the tenant middleware exempts it; the business comes from the
 * event). The signature is checked over the raw bytes; a body without a valid
 * one is rejected with 401 and logged, and nothing is recorded.
 */
@Controller('webhooks')
export class PaymentWebhookController {
  private readonly logger = new Logger(PaymentWebhookController.name);

  constructor(private readonly webhook: HandlePaymentWebhookUseCase) {}

  @Post('payments')
  @HttpCode(200)
  async receive(
    @Req() request: { rawBody?: Buffer; ip?: string },
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Query() query: Record<string, unknown>,
  ): Promise<{ ok: true; outcome: PaymentEventOutcome }> {
    const result = await this.webhook.execute({
      rawBody: request.rawBody?.toString('utf8') ?? '',
      // Each gateway signs in its own header: the fake one in `x-payment-signature`, Mercado Pago in `x-signature`.
      signature:
        single(headers[PAYMENT_SIGNATURE_HEADER]) ??
        single(headers[MERCADOPAGO_SIGNATURE_HEADER]),
      context: {
        headers: Object.fromEntries(
          Object.entries(headers).map(([name, value]) => [
            name.toLowerCase(),
            single(value),
          ]),
        ),
        query: Object.fromEntries(
          Object.entries(query).map(([name, value]) => [name, single(value)]),
        ),
      },
    });
    if (!result.ok && result.error instanceof InvalidWebhookSignature) {
      this.logger.warn(
        `Rejected a payment webhook with an invalid signature (ip: ${request.ip ?? 'unknown'}).`,
      );
    }
    return { ok: true, outcome: respond(result).outcome };
  }
}
