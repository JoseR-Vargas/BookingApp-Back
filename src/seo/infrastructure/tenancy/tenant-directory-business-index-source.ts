// ===== NEGOCIOS PARA EL SITEMAP (spec 45) =====
// Walks every business of the installation, one after the other, each one
// inside its own scope (the same pattern as the scheduler of the reminders):
// the access gate and the catalog read the data of that business only.

import { Inject, Injectable } from '@nestjs/common';
import {
  TENANT_SCOPE,
  TenantScope,
} from '../../../shared/application/tenant-context.port';
import {
  TENANT_ACCESS_GATE,
  TenantAccessGate,
} from '../../../tenancy/application/ports/tenant-access-gate.port';
import {
  TENANT_DIRECTORY,
  TenantDirectory,
} from '../../../tenancy/application/ports/tenant-directory.port';
import { GetTrialStatusUseCase } from '../../../tenancy/application/use-cases/get-trial-status.use-case';
import { Tenant } from '../../../tenancy/domain/tenant';
import { BusinessIndexSource } from '../../application/ports/business-index-source.port';
import {
  SEO_SERVICE_COUNTER,
  ServiceCounter,
} from '../../application/ports/service-counter.port';
import { BusinessIndexFacts } from '../../domain/indexable-business';

/**
 * Each business costs a few reads (spec 45, identified risks), so the reads
 * stop at the first condition that already leaves the business out. A fact
 * that was not read keeps its closed value (no access, no services): it only
 * feeds `isIndexable`, which already answers false.
 */
@Injectable()
export class TenantDirectoryBusinessIndexSource implements BusinessIndexSource {
  constructor(
    @Inject(TENANT_DIRECTORY) private readonly directory: TenantDirectory,
    @Inject(TENANT_SCOPE) private readonly scope: TenantScope,
    @Inject(TENANT_ACCESS_GATE) private readonly access: TenantAccessGate,
    private readonly trial: GetTrialStatusUseCase,
    @Inject(SEO_SERVICE_COUNTER) private readonly services: ServiceCounter,
  ) {}

  async listFacts(): Promise<BusinessIndexFacts[]> {
    const tenants = await this.directory.list();
    const facts: BusinessIndexFacts[] = [];
    for (const tenant of tenants) {
      facts.push(await this.factsOf(tenant));
    }
    return facts;
  }

  private async factsOf(tenant: Tenant): Promise<BusinessIndexFacts> {
    const unread: BusinessIndexFacts = {
      slug: tenant.slug,
      active: tenant.status === 'active',
      isDefault: tenant.isDefault,
      accessOpen: false,
      trialBlocked: false,
      serviceCount: 0,
    };
    if (!unread.active || unread.isDefault) return unread;
    return this.scope.run(
      { id: tenant.id, slug: tenant.slug, isDefault: tenant.isDefault },
      async () => {
        // The gate reads the subscription of the business: inside its scope.
        if (!(await this.access.isOpen(tenant))) return unread;
        const accessOpen = { ...unread, accessOpen: true };
        if (await this.trialBlocked()) {
          return { ...accessOpen, trialBlocked: true };
        }
        return {
          ...accessOpen,
          serviceCount: await this.services.countOffered(),
        };
      },
    );
  }

  /**
   * Whether the trial reached its deadline or its cap. A trial that cannot
   * be read counts as blocked: the sitemap fails closed, unlike the booking
   * gate, which fails open so a booking is never lost.
   */
  private async trialBlocked(): Promise<boolean> {
    const status = await this.trial.execute();
    return !status.ok || status.value?.blocked === true;
  }
}
