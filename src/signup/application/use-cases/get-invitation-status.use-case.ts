// ===== CASO DE USO: ¿LA INVITACIÓN ESTÁ PENDIENTE? =====
// What the owner of the system reads in the detail of a business (spec 51): "Invitación pendiente
// (vence el <fecha>)" until the admin accepts it. A business never invited has nothing pending.
import { Inject, Injectable } from '@nestjs/common';
import {
  TENANT_SCOPE,
  TenantScope,
} from '../../../shared/application/tenant-context.port';
import {
  InvitationStatus,
  invitationStatusOf,
} from '../../domain/admin-invitation';
import {
  ADMIN_INVITATION_STORE,
  AdminInvitationStore,
} from '../ports/admin-invitation-store.port';

@Injectable()
export class GetInvitationStatusUseCase {
  constructor(
    @Inject(TENANT_SCOPE) private readonly scope: TenantScope,
    @Inject(ADMIN_INVITATION_STORE)
    private readonly store: AdminInvitationStore,
  ) {}

  execute(business: { id: string; slug: string }): Promise<InvitationStatus> {
    return this.scope.run(
      { id: business.id, slug: business.slug, isDefault: false },
      async () => invitationStatusOf(await this.store.list()),
    );
  }
}
