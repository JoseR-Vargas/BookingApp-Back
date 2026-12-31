// ===== CASO DE USO: PREPARAR EL NEGOCIO INVITADO =====
// Inside a business the owner of the system just created (spec 51): the same base and owner as the
// signup, the owner INACTIVE and with a password nobody knows (the same hasher over 32 random bytes
// that are thrown away), the trial Pro, and the invitation that lets the admin choose the real
// password. Inactive, the account cannot log in nor ask for a link to change the password until it
// accepts (the rules of every inactive account).
import { Inject, Injectable } from '@nestjs/common';
import {
  SESSION_TOKENS,
  SessionTokens,
} from '../../../auth/application/ports/session-tokens.port';
import {
  TENANT_SCOPE,
  TenantScope,
} from '../../../shared/application/tenant-context.port';
import { Result, ok } from '../../../shared/domain/result';
import { Tenant } from '../../../tenancy/domain/tenant';
import { ValidBusinessInvite } from '../../domain/signup.rules';
import {
  TRIAL_PLAN_STARTER,
  TrialPlanStarter,
} from '../ports/trial-plan-starter.port';
import {
  IssueInvitationUseCase,
  IssuedInvitation,
} from './issue-invitation.use-case';
import { PrepareBusinessUseCase } from './prepare-business.use-case';

@Injectable()
export class SetUpInvitedBusinessUseCase {
  constructor(
    @Inject(TENANT_SCOPE) private readonly scope: TenantScope,
    private readonly prepare: PrepareBusinessUseCase,
    @Inject(SESSION_TOKENS) private readonly tokens: SessionTokens,
    @Inject(TRIAL_PLAN_STARTER) private readonly trialPlan: TrialPlanStarter,
    private readonly issue: IssueInvitationUseCase,
  ) {}

  execute(
    tenant: Tenant,
    invite: ValidBusinessInvite,
  ): Promise<Result<IssuedInvitation>> {
    return this.scope.run(
      { id: tenant.id, slug: tenant.slug, isDefault: false },
      async () => {
        const owner = await this.prepare.execute({
          email: invite.email,
          adminName: invite.adminName,
          // Never shown, never stored in the clear: no password verifies the hash until the admin
          // chooses one.
          password: this.tokens.issue().token,
          active: false,
        });
        if (!owner.ok) return owner;
        if (tenant.trialEndsAt) await this.trialPlan.start(tenant.trialEndsAt);
        return ok(
          await this.issue.execute({
            adminUserId: owner.value.id,
            to: invite.email,
            adminName: invite.adminName,
            businessName: tenant.name,
            tenantSlug: tenant.slug,
          }),
        );
      },
    );
  }
}
