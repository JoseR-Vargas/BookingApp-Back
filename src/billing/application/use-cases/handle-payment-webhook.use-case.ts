// ===== CASO DE USO: WEBHOOK DE LA PASARELA =====
// The public door of the gateway (spec 23): the signature is verified before
// anything else; the business comes from the event itself and the rest runs
// inside its scope.
import { Inject, Injectable } from '@nestjs/common';
import { Result, err } from '../../../shared/domain/result';
import { InvalidWebhookSignature } from '../../domain/billing.errors';
import {
  PAYMENT_GATEWAY,
  EventParser,
  WebhookVerifier,
} from '../../../payments/application/ports/payment-gateway.port';
import { WebhookContext } from '../../../payments/domain/gateway.types';
import { PaymentEventOutcome } from './apply-payment-event.use-case';
import { ApplyGatewayEventUseCase } from './apply-gateway-event.use-case';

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
    private readonly applyGateway: ApplyGatewayEventUseCase,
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
    return this.applyGateway.execute(received);
  }
}
