// ===== CASO DE USO: EL DUEÑO DEL SISTEMA AGREGA UN NEGOCIO =====
// The owner of the system creates a business from `/owner/negocios` (spec 51) with the provisioning of
// the signup: the data of the signup without a password, one trial per mailbox, the trial Pro of 21
// days without a card waiting for the admin, and an invitation by email. The business is closed to the
// public until the admin accepts it, like a business whose email is not confirmed (spec 34). If setting
// it up fails, the business is erased and the mailbox given back; a mail that does not leave undoes
// nothing.
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import { COUNTRIES } from '../../../shared/domain/country';
import { Result, ok } from '../../../shared/domain/result';
import {
  TENANT_ERASER,
  TenantEraser,
} from '../../../tenancy/application/ports/tenant-eraser.port';
import { TenantService } from '../../../tenancy/application/tenant.service';
import { DEFAULT_STORAGE_QUOTA_BYTES } from '../../../tenancy/domain/storage.rules';
import { newTrial } from '../../../tenancy/domain/trial.rules';
import { chooseSignupCountry } from '../../domain/signup-country.rules';
import {
  BusinessInviteDraft,
  validateBusinessInvite,
} from '../../domain/signup.rules';
import { withCompensation } from '../with-compensation';
import { ClaimTrialEmailUseCase } from './claim-trial-email.use-case';
import { SetUpInvitedBusinessUseCase } from './set-up-invited-business.use-case';

/** What the owner of the system gets back: the business, its link and whether the mail left. */
export interface InvitedBusiness {
  tenant: { id: string; slug: string; name: string };
  invitation: { expiresAt: Date };
  invitationSent: boolean;
}

@Injectable()
export class InviteBusinessUseCase {
  constructor(
    private readonly claim: ClaimTrialEmailUseCase,
    private readonly tenants: TenantService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(TENANT_ERASER) private readonly eraser: TenantEraser,
    private readonly setUp: SetUpInvitedBusinessUseCase,
  ) {}

  async execute(
    draft: BusinessInviteDraft & { country?: unknown },
  ): Promise<Result<InvitedBusiness>> {
    const valid = validateBusinessInvite(draft);
    if (!valid.ok) return valid;
    const invite = valid.value;
    // Every country, whatever the public signup accepts (spec 60).
    const country = chooseSignupCountry(draft.country, COUNTRIES);
    if (!country.ok) return country;

    const claimed = await this.claim.execute(invite.email, invite.slug);
    if (!claimed.ok) return claimed;
    const mailbox = claimed.value;

    const created = await withCompensation(
      () =>
        this.tenants.create({
          slug: invite.slug,
          name: invite.businessName,
          country: country.value,
          trial: newTrial(this.clock.now()),
          storageQuotaBytes: DEFAULT_STORAGE_QUOTA_BYTES,
          pendingEmailVerification: true,
        }),
      () => mailbox.release(),
    );
    if (!created.ok) return created;
    const tenant = created.value;

    return withCompensation(
      async () => {
        const issued = await this.setUp.execute(tenant, invite);
        if (!issued.ok) return issued;
        return ok({
          tenant: { id: tenant.id, slug: tenant.slug, name: tenant.name },
          ...issued.value,
        });
      },
      async () => {
        await mailbox.release().catch(() => undefined);
        await this.eraser.erase(tenant.id);
      },
    );
  }
}
