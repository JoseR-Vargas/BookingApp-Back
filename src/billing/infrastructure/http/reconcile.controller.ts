import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ReconcileReport,
  ReconcileSubscriptionsUseCase,
} from '../../application/use-cases/reconcile-subscriptions.use-case';
import { CronSecretGuard } from '../../../shared/infrastructure/http/cron-secret.guard';

/**
 * The daily check of the subscriptions (spec 31), called by the scheduled job of the host. It
 * belongs to no business (the tenant middleware exempts it) and only the job's secret opens it.
 */
@Controller('billing')
@UseGuards(CronSecretGuard)
export class ReconcileController {
  constructor(private readonly reconcile: ReconcileSubscriptionsUseCase) {}

  @Get('reconcile')
  run(): Promise<ReconcileReport> {
    return this.reconcile.execute();
  }
}
