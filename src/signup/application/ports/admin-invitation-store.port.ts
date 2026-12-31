// ===== PORT: THE INVITATIONS OF THE ADMINS =====
// The links that let the admin of a business created by the owner of the system choose its password
// (spec 51). Every method acts on the business in force.
import {
  AdminInvitation,
  NewAdminInvitation,
} from '../../domain/admin-invitation';

export interface AdminInvitationStore {
  /** Stores a new link, unused and not revoked. */
  create(invitation: NewAdminInvitation): Promise<void>;
  /** Marks every link of the account that is still unused as revoked at `at`. */
  revokeAllOfUser(adminUserId: string, at: Date): Promise<void>;
  /** The link stored under `tokenHash` in the business in force, or null. */
  findByTokenHash(tokenHash: string): Promise<AdminInvitation | null>;
  /**
   * Marks the link used, atomically: true for the one call that marked it, false when it was used,
   * revoked or does not exist.
   */
  markUsed(id: string, at: Date): Promise<boolean>;
  /** Every link of the business in force, newest first. */
  list(): Promise<AdminInvitation[]>;
}

export const ADMIN_INVITATION_STORE = Symbol('ADMIN_INVITATION_STORE');
