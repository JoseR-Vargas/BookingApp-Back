// Extending the trial of a business of the installation (spec 25): the days
// are added to its deadline. A trial that expired cannot be extended: the
// business must be reactivated first.

import { Inject, Injectable } from '@nestjs/common';
import {
  SUBSCRIPTION_ADMINISTRATOR,
  SubscriptionAdministrator,
} from '../../../billing/application/ports/subscription-administrator.port';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import { Result, err, ok } from '../../../shared/domain/result';
import { TENANT_CACHE_INVALIDATOR } from '../../../tenancy/application/ports/tenant-cache.port';
import { TenantCacheInvalidator } from '../../../tenancy/application/ports/tenant-cache.port';
import { TENANT_LIFECYCLE_WRITER } from '../../../tenancy/application/ports/tenant-lifecycle.port';
import { TenantLifecycleWriter } from '../../../tenancy/application/ports/tenant-lifecycle.port';
import { addDays } from '../../domain/period.rules';
import { PlatformBusiness, findBusiness } from '../../domain/platform-business';
import { PlatformBusinessNotFound } from '../../domain/platform.errors';
import { canExtendTrial } from '../../domain/platform.rules';
import { PlatformBusinessReader } from '../platform-business-reader';
import { PLATFORM_AUDIT } from '../ports/platform-audit.port';
import { PlatformAudit } from '../ports/platform-audit.port';

@Injectable()
export class ExtendTrialUseCase {
  constructor(
    private readonly reader: PlatformBusinessReader,
    @Inject(TENANT_LIFECYCLE_WRITER)
    private readonly writer: TenantLifecycleWriter,
    @Inject(SUBSCRIPTION_ADMINISTRATOR)
    private readonly subscriptions: SubscriptionAdministrator,
    @Inject(TENANT_CACHE_INVALIDATOR)
    private readonly cache: TenantCacheInvalidator,
    @Inject(PLATFORM_AUDIT) private readonly audit: PlatformAudit,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(id: string, days: unknown): Promise<Result<PlatformBusiness>> {
    const now = this.clock.now();
    const business = findBusiness(await this.reader.list(), id);
    if (!business) return err(new PlatformBusinessNotFound());
    const allowed = canExtendTrial(
      { trialEndsAt: business.trial ? business.trial.endsAt : null },
      days,
      now,
    );
    if (!allowed.ok) return err(allowed.error);
    const endsAt = addDays(business.trial!.endsAt, allowed.value);

    // The subscription goes first: if the second write fails, the owner can repeat the action.
    await this.subscriptions.moveTrialEnd(business.id, endsAt, now);
    await this.writer.setTrialEndsAt(business.id, endsAt);
    this.cache.invalidate(business.slug);
    await this.audit.record({
      businessId: business.id,
      action: 'extend-trial',
      from: null,
      to: null,
      detail: `${allowed.value} días (nuevo límite ${endsAt.toISOString()})`,
    });
    const updated = findBusiness(await this.reader.list(), business.id);
    return updated ? ok(updated) : err(new PlatformBusinessNotFound());
  }
}
