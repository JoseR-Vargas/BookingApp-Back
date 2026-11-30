// ===== CASO DE USO: CONFIRMAR EL CORREO =====
// The owner opens the link of the email (spec 34): the business opens to the public and its 21 days of
// trial start counting from now. The link is single use and lasts 48 hours.
import { Inject, Injectable } from '@nestjs/common';
import {
  SESSION_TOKENS,
  SessionTokens,
} from '../../../auth/application/ports/session-tokens.port';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import {
  TENANT_SCOPE,
  TenantScope,
} from '../../../shared/application/tenant-context.port';
import { Result, err, ok } from '../../../shared/domain/result';
import {
  TENANT_CACHE_INVALIDATOR,
  TenantCacheInvalidator,
} from '../../../tenancy/application/ports/tenant-cache.port';
import {
  TENANT_EMAIL_VERIFIER,
  TenantEmailVerifier,
} from '../../../tenancy/application/ports/tenant-email-verifier.port';
import { TenantService } from '../../../tenancy/application/tenant.service';
import { TRIAL_DAYS } from '../../../tenancy/domain/trial.rules';
import { InvalidVerificationLink } from '../../domain/verification.errors';
import {
  EMAIL_VERIFICATION_STORE,
  EmailVerificationStore,
} from '../ports/email-verification-store.port';
import {
  TRIAL_PLAN_STARTER,
  TrialPlanStarter,
} from '../ports/trial-plan-starter.port';

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class VerifyEmailUseCase {
  constructor(
    @Inject(EMAIL_VERIFICATION_STORE)
    private readonly store: EmailVerificationStore,
    private readonly tenants: TenantService,
    @Inject(TENANT_SCOPE) private readonly scope: TenantScope,
    @Inject(TRIAL_PLAN_STARTER) private readonly trialPlan: TrialPlanStarter,
    @Inject(TENANT_EMAIL_VERIFIER)
    private readonly verifier: TenantEmailVerifier,
    @Inject(TENANT_CACHE_INVALIDATOR)
    private readonly cache: TenantCacheInvalidator,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(SESSION_TOKENS) private readonly tokens: SessionTokens,
  ) {}

  async execute(token: unknown): Promise<Result<{ slug: string }>> {
    if (typeof token !== 'string' || token === '') {
      return err(new InvalidVerificationLink());
    }
    const now = this.clock.now();
    const link = await this.store.findByTokenHash(this.tokens.hash(token));
    if (!link || link.expiresAt.getTime() <= now.getTime()) {
      return err(new InvalidVerificationLink());
    }
    const resolved = await this.tenants.resolve(link.tenantSlug);
    if (!resolved.ok) return err(new InvalidVerificationLink());
    const tenant = resolved.value;

    const endsAt = new Date(now.getTime() + TRIAL_DAYS * DAY_MS);
    await this.scope.run(
      { id: tenant.id, slug: tenant.slug, isDefault: false },
      () => this.trialPlan.restart(endsAt),
    );
    await this.verifier.markEmailVerified(tenant.id, now, endsAt);
    this.cache.invalidate(tenant.slug);
    await this.store.deleteFor(tenant.slug);
    return ok({ slug: tenant.slug });
  }
}
