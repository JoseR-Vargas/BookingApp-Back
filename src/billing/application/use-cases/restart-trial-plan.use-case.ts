// ===== CASO DE USO: LA PRUEBA CUENTA DESDE LA CONFIRMACIÓN =====
// The owner confirmed the email (spec 34): the trial of the plan Pro ends `endsAt`, counted from now.
// A business that already pays is left alone. It runs INSIDE the scope of the business.
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import {
  SUBSCRIPTION_READER,
  SUBSCRIPTION_WRITER,
  SubscriptionReader,
  SubscriptionWriter,
} from '../ports/subscription.repository';

@Injectable()
export class RestartTrialPlanUseCase {
  constructor(
    @Inject(SUBSCRIPTION_READER) private readonly reader: SubscriptionReader,
    @Inject(SUBSCRIPTION_WRITER) private readonly writer: SubscriptionWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(endsAt: Date): Promise<void> {
    const current = await this.reader.find();
    if (!current || current.status !== 'trialing') return;
    await this.writer.save({
      ...current,
      currentPeriodEnd: endsAt,
      updatedAt: this.clock.now(),
    });
  }
}
