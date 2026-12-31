import { randomUUID } from 'node:crypto';
import { AdminInvitationStore } from '../../../application/ports/admin-invitation-store.port';
import {
  AdminInvitation,
  NewAdminInvitation,
} from '../../../domain/admin-invitation';
import { TenantRows } from '../../../../shared/infrastructure/tenancy/tenant-partition';

const copy = (invitation: AdminInvitation): AdminInvitation => ({
  ...invitation,
  createdAt: new Date(invitation.createdAt),
  expiresAt: new Date(invitation.expiresAt),
  usedAt: invitation.usedAt ? new Date(invitation.usedAt) : null,
  revokedAt: invitation.revokedAt ? new Date(invitation.revokedAt) : null,
});

/** Keeps the invitations of the admins in memory, one partition per business (spec 51). */
export class InMemoryAdminInvitationStore implements AdminInvitationStore {
  private readonly rows = new TenantRows<AdminInvitation>();

  create(invitation: NewAdminInvitation): Promise<void> {
    this.rows.add(
      copy({ ...invitation, id: randomUUID(), usedAt: null, revokedAt: null }),
    );
    return Promise.resolve();
  }

  revokeAllOfUser(adminUserId: string, at: Date): Promise<void> {
    for (const invitation of this.rows.filter(
      (row) =>
        row.adminUserId === adminUserId &&
        row.usedAt === null &&
        row.revokedAt === null,
    )) {
      invitation.revokedAt = new Date(at);
    }
    return Promise.resolve();
  }

  findByTokenHash(tokenHash: string): Promise<AdminInvitation | null> {
    const found = this.rows.find((row) => row.tokenHash === tokenHash);
    return Promise.resolve(found ? copy(found) : null);
  }

  markUsed(id: string, at: Date): Promise<boolean> {
    const found = this.rows.find((row) => row.id === id);
    if (!found || found.usedAt !== null || found.revokedAt !== null) {
      return Promise.resolve(false);
    }
    found.usedAt = new Date(at);
    return Promise.resolve(true);
  }

  list(): Promise<AdminInvitation[]> {
    return Promise.resolve(
      this.rows
        .all()
        .map(copy)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    );
  }
}
