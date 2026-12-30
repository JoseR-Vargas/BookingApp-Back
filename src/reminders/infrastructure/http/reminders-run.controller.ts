import { Controller, Get, UseGuards } from '@nestjs/common';
import { CronSecretGuard } from '../../../shared/infrastructure/http/cron-secret.guard';
import { respond } from '../../../shared/infrastructure/http/respond';
import {
  RemindersRoundReport,
  RunRemindersRoundUseCase,
} from '../../application/use-cases/run-reminders-round.use-case';

/**
 * One round of reminders (spec 46), called every 15 minutes by the scheduled workflow of GitHub
 * (`.github/workflows/reminders.yml`). It belongs to no business (the tenant middleware exempts
 * it) and only the secret of the job opens it.
 */
@Controller('reminders')
@UseGuards(CronSecretGuard)
export class RemindersRunController {
  constructor(private readonly runRound: RunRemindersRoundUseCase) {}

  @Get('run')
  async run(): Promise<RemindersRoundReport> {
    return respond(await this.runRound.execute());
  }
}
