// ===== CASO DE USO: REENVIAR LA INVITACIÓN =====
// "Reenviar invitación" of `/owner` (spec 51): a new link of 7 days for the admin of the business, and
// the earlier ones stop serving. Only while the invitation is pending.
import { Inject, Injectable } from '@nestjs/common';
import {
  ADMIN_USER_READER,
  AdminUserReader,
} from '../../../auth/application/ports/admin-user.reader';
import {
  TENANT_SCOPE,
  TenantScope,
} from '../../../shared/application/tenant-context.port';
import { Result, err, ok } from '../../../shared/domain/result';
import {
  InvitationAlreadyAccepted,
  NoPendingInvitation,
} from '../../domain/invitation.errors';
import {
  ADMIN_INVITATION_STORE,
  AdminInvitationStore,
} from '../ports/admin-invitation-store.port';
import {
  IssueInvitationUseCase,
  IssuedInvitation,
} from './issue-invitation.use-case';

@Injectable()
export class ResendInvitationUseCase {
  constructor(
    @Inject(TENANT_SCOPE) private readonly scope: TenantScope,
    @Inject(ADMIN_INVITATION_STORE)
    private readonly store: AdminInvitationStore,
    @Inject(ADMIN_USER_READER) private readonly users: AdminUserReader,
    private readonly issue: IssueInvitationUseCase,
  ) {}

  execute(business: {
    id: string;
    slug: string;
    name: string;
  }): Promise<Result<IssuedInvitation>> {
    return this.scope.run(
      { id: business.id, slug: business.slug, isDefault: false },
      async () => {
        const invitations = await this.store.list();
        if (invitations.some((invitation) => invitation.usedAt !== null)) {
          return err(new InvitationAlreadyAccepted());
        }
        const latest = invitations[0];
        const admin = latest
          ? await this.users.findById(latest.adminUserId)
          : null;
        if (!admin) return err(new NoPendingInvitation());
        return ok(
          await this.issue.execute({
            adminUserId: admin.id,
            to: admin.email,
            adminName: admin.name,
            businessName: business.name,
            tenantSlug: business.slug,
          }),
        );
      },
    );
  }
}
