// ===== CASO DE USO: EMPEZAR LA PRUEBA COMO PLAN PRO =====
// A new business tries the plan Pro for the days of its trial (spec 33). The trial is a subscription,
// so the limits of Pro are enforced by the code that already enforces every plan. It runs INSIDE the
// scope of the new business.
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import { Result } from '../../../shared/domain/result';
import { Subscription } from '../../domain/subscription';
import { startTrialing } from '../../domain/subscription.rules';
import {
  SUBSCRIPTION_READER,
  SUBSCRIPTION_WRITER,
  SubscriptionReader,
  SubscriptionWriter,
} from '../ports/subscription.repository';

/** The plan the trial gives: the one the owner is invited to buy. */
export const TRIAL_PLAN_ID = 'pro';

@Injectable()
export class StartTrialPlanUseCase {
  constructor(
    @Inject(SUBSCRIPTION_READER) private readonly reader: SubscriptionReader,
    @Inject(SUBSCRIPTION_WRITER) private readonly writer: SubscriptionWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(endsAt: Date): Promise<Result<Subscription>> {
    const trial = startTrialing(
      await this.reader.find(),
      {
        planId: TRIAL_PLAN_ID,
        externalPaymentId: null,
        currentPeriodEnd: endsAt,
      },
      this.clock.now(),
    );
    if (trial.ok) await this.writer.save(trial.value);
    return trial;
  }
}
