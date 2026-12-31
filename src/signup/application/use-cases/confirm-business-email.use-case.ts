// ===== CASO DE USO: EL CORREO DEL NEGOCIO QUEDÓ CONFIRMADO =====
// The owner proved the email is theirs, by the link of confirmation (spec 34) or by accepting the
// invitation (spec 51): the business opens to the public and its 21 days of the trial Pro count from
// now. One place for both, so the dates of the trial are never computed twice.
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import {
  TENANT_SCOPE,
  TenantScope,
} from '../../../shared/application/tenant-context.port';
import {
  TENANT_CACHE_INVALIDATOR,
  TenantCacheInvalidator,
} from '../../../tenancy/application/ports/tenant-cache.port';
import {
  TENANT_EMAIL_VERIFIER,
  TenantEmailVerifier,
} from '../../../tenancy/application/ports/tenant-email-verifier.port';
import { TRIAL_DAYS } from '../../../tenancy/domain/trial.rules';
import {
  TRIAL_PLAN_STARTER,
  TrialPlanStarter,
} from '../ports/trial-plan-starter.port';

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class ConfirmBusinessEmailUseCase {
  constructor(
    @Inject(TENANT_SCOPE) private readonly scope: TenantScope,
    @Inject(TRIAL_PLAN_STARTER) private readonly trialPlan: TrialPlanStarter,
    @Inject(TENANT_EMAIL_VERIFIER)
    private readonly verifier: TenantEmailVerifier,
    @Inject(TENANT_CACHE_INVALIDATOR)
    private readonly cache: TenantCacheInvalidator,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Answers when the trial ends. */
  async execute(tenant: { id: string; slug: string }): Promise<Date> {
    const now = this.clock.now();
    const endsAt = new Date(now.getTime() + TRIAL_DAYS * DAY_MS);
    await this.scope.run(
      { id: tenant.id, slug: tenant.slug, isDefault: false },
      () => this.trialPlan.restart(endsAt),
    );
    await this.verifier.markEmailVerified(tenant.id, now, endsAt);
    this.cache.invalidate(tenant.slug);
    return endsAt;
  }
}
