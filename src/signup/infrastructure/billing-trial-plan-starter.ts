import { Injectable } from '@nestjs/common';
import { RestartTrialPlanUseCase } from '../../billing/application/use-cases/restart-trial-plan.use-case';
import { StartTrialPlanUseCase } from '../../billing/application/use-cases/start-trial-plan.use-case';
import { TrialPlanStarter } from '../application/ports/trial-plan-starter.port';

/** Sets up the trial as a subscription of the plan Pro, with the billing use case. */
@Injectable()
export class BillingTrialPlanStarter implements TrialPlanStarter {
  constructor(
    private readonly startTrial: StartTrialPlanUseCase,
    private readonly restartTrial: RestartTrialPlanUseCase,
  ) {}

  async start(endsAt: Date): Promise<void> {
    const started = await this.startTrial.execute(endsAt);
    if (!started.ok) throw started.error;
  }

  restart(endsAt: Date): Promise<void> {
    return this.restartTrial.execute(endsAt);
  }
}
