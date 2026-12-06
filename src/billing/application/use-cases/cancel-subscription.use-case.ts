// ===== CASO DE USO: CANCELAR AL FIN DEL PERÍODO =====
// Nobody loses their agenda with one click: the subscription ends when the
// period ends, and the owner may resume before (spec 23).
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import { Result, err, ok } from '../../../shared/domain/result';
import { SubscriptionNotUpdated } from '../../domain/billing.errors';
import { Subscription } from '../../domain/subscription';
import { requestCancellation } from '../../domain/subscription.rules';
import {
  PAYMENT_GATEWAY,
  RecurringController,
} from '../../../payments/application/ports/payment-gateway.port';
import {
  SUBSCRIPTION_READER,
  SUBSCRIPTION_WRITER,
  SubscriptionReader,
  SubscriptionWriter,
} from '../ports/subscription.repository';

@Injectable()
export class CancelSubscriptionUseCase {
  constructor(
    @Inject(SUBSCRIPTION_READER) private readonly reader: SubscriptionReader,
    @Inject(SUBSCRIPTION_WRITER) private readonly writer: SubscriptionWriter,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: RecurringController,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(): Promise<Result<Subscription>> {
    const current = await this.reader.find();
    const next = requestCancellation(current, this.clock.now());
    if (!next.ok) return next;
    if (current && !current.cancelAtPeriodEnd) {
      if (current.externalPaymentId) {
        try {
          await this.gateway.cancelAtPeriodEnd(current.externalPaymentId);
        } catch {
          // The gateway did not confirm it: nothing is saved, so we never say "cancelled" when it is not.
          return err(new SubscriptionNotUpdated());
        }
      }
      await this.writer.save(next.value);
    }
    return ok(next.value);
  }
}
