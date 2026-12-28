// ===== CASO DE USO: UNA RONDA DE RECORDATORIOS =====
// Walks the active businesses one by one, each one inside its own scope, and
// sends the reminders that are due (spec 24). Since spec 46 the round is also
// triggered over HTTP, so it must hold in serverless:
// - a lease in the database keeps two rounds from running at the same time,
//   on one instance or on several;
// - no new business starts once the time budget is spent, and the next round
//   starts with the first business this one left pending (the cursor).

import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import {
  TENANT_SCOPE,
  TenantScope,
} from '../../../shared/application/tenant-context.port';
import { Result, ok } from '../../../shared/domain/result';
import {
  TENANT_DIRECTORY,
  TenantDirectory,
} from '../../../tenancy/application/ports/tenant-directory.port';
import { Tenant } from '../../../tenancy/domain/tenant';
import {
  REMINDERS_ROUND_LOG,
  REMINDERS_ROUND_POLICY,
  REMINDER_ROUND_LOCK,
  ReminderRoundLock,
  RemindersRoundLog,
  RemindersRoundPolicy,
} from '../ports/reminder-round-lock.port';
import { SendDueRemindersUseCase } from './send-due-reminders.use-case';

/** What a round did. */
export interface RemindersRoundReport {
  /** `busy` when another round held the lock and this one sent nothing. */
  skipped: 'busy' | null;
  /** The active businesses. */
  tenants: number;
  /** The businesses processed in this round. */
  processed: number;
  /** The businesses left for the next round because of the budget. */
  pending: number;
  sent: number;
  failed: number;
}

const BUSY: RemindersRoundReport = {
  skipped: 'busy',
  tenants: 0,
  processed: 0,
  pending: 0,
  sent: 0,
  failed: 0,
};

/** The businesses starting with the one of the cursor; the first one when it is gone. */
const fromCursor = (tenants: Tenant[], cursor: string | null): Tenant[] => {
  const start = tenants.findIndex((tenant) => tenant.id === cursor);
  return start <= 0
    ? tenants
    : [...tenants.slice(start), ...tenants.slice(0, start)];
};

@Injectable()
export class RunRemindersRoundUseCase {
  constructor(
    @Inject(TENANT_DIRECTORY) private readonly directory: TenantDirectory,
    @Inject(TENANT_SCOPE) private readonly scope: TenantScope,
    private readonly sendDue: SendDueRemindersUseCase,
    @Inject(REMINDER_ROUND_LOCK) private readonly lock: ReminderRoundLock,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(REMINDERS_ROUND_POLICY)
    private readonly policy: RemindersRoundPolicy,
    @Inject(REMINDERS_ROUND_LOG) private readonly log: RemindersRoundLog,
  ) {}

  async execute(): Promise<Result<RemindersRoundReport>> {
    const startedAt = this.clock.now().getTime();
    const lease = await this.lock.acquire(
      this.clock.now(),
      this.policy.leaseMs,
    );
    if (!lease) return ok(BUSY);

    // When the round fails before it walks anything, the next one starts where this one would have.
    let cursor = lease.cursorTenantId;
    try {
      const active = (await this.directory.list()).filter(
        (tenant) => tenant.status === 'active',
      );
      const order = fromCursor(active, lease.cursorTenantId);
      const report: RemindersRoundReport = {
        skipped: null,
        tenants: active.length,
        processed: 0,
        pending: 0,
        sent: 0,
        failed: 0,
      };

      cursor = null;
      for (const [index, tenant] of order.entries()) {
        // The first business always runs, so a round never ends without progress.
        const spent = this.clock.now().getTime() - startedAt;
        if (index > 0 && spent >= this.policy.budgetMs) {
          cursor = tenant.id;
          report.pending = order.length - index;
          break;
        }
        const outcome = await this.runTenant(tenant);
        report.processed += 1;
        report.sent += outcome.sent;
        report.failed += outcome.failed;
      }
      return ok(report);
    } finally {
      await this.lock.release(lease.token, cursor, this.clock.now());
    }
  }

  /** The reminders of one business, inside its scope; a failure never stops the round. */
  private async runTenant(
    tenant: Tenant,
  ): Promise<{ sent: number; failed: number }> {
    try {
      return await this.scope.run(
        { id: tenant.id, slug: tenant.slug, isDefault: tenant.isDefault },
        async () => {
          const result = await this.sendDue.execute();
          if (!result.ok) {
            this.log.failed(tenant.slug, result.error.message);
            return { sent: 0, failed: 0 };
          }
          const { sent, failed, skipped } = result.value;
          this.log.done(tenant.slug, sent, failed, skipped);
          return { sent, failed };
        },
      );
    } catch (error) {
      this.log.failed(
        tenant.slug,
        error instanceof Error ? error.message : String(error),
      );
      return { sent: 0, failed: 0 };
    }
  }
}
