// ===== CASO DE USO: ACEPTAR LA INVITACIÓN =====
// The admin of a business created by the owner of the system chooses its password (spec 51). The
// password is checked first, so a short one spends nothing. The link is claimed, the password is set
// and the account activated with `ActivateInvitedAdminUseCase` (it closes every session of the
// account), and choosing it confirms the email: the business opens and its 21 days of the trial Pro count from now. No session is opened.
// It runs INSIDE the scope of the business of the request (`X-Tenant`).
import { Inject, Injectable } from '@nestjs/common';
import { ActivateInvitedAdminUseCase } from '../../../auth/application/use-cases/activate-invited-admin.use-case';
import { validatePassword } from '../../../auth/domain/admin-user.rules';
import {
  TENANT_CONTEXT,
  TenantContext,
} from '../../../shared/application/tenant-context.port';
import { Result, err, ok } from '../../../shared/domain/result';
import { InvalidInvitationLink } from '../../domain/invitation.errors';
import { ClaimInvitationUseCase } from './claim-invitation.use-case';
import { ConfirmBusinessEmailUseCase } from './confirm-business-email.use-case';

export interface AcceptInvitationCommand {
  token: string;
  password: unknown;
}

@Injectable()
export class AcceptInvitationUseCase {
  constructor(
    private readonly claim: ClaimInvitationUseCase,
    private readonly activate: ActivateInvitedAdminUseCase,
    private readonly confirm: ConfirmBusinessEmailUseCase,
    @Inject(TENANT_CONTEXT) private readonly context: TenantContext,
  ) {}

  async execute(command: AcceptInvitationCommand): Promise<Result<void>> {
    const password = validatePassword(command.password);
    if (!password.ok) return password;
    const claimed = await this.claim.execute(command.token);
    if (!claimed.ok) return claimed;
    const activated = await this.activate.execute(
      claimed.value.adminUserId,
      password.value,
    );
    if (!activated.ok) return err(new InvalidInvitationLink());
    await this.confirm.execute(this.context.current());
    return ok(undefined);
  }
}
