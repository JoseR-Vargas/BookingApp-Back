// ===== INVITACIÓN AL ADMIN DE UN NEGOCIO =====
// The owner of the system creates a business and invites its admin by email (spec 51). Only the hash
// of the token is kept; the link lasts 7 days, serves once, and a new link revokes the earlier ones.
// Pure.

/** A link lasts 7 days: it arrives unannounced and may be read days later. */
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** A link that lets the admin of a new business choose its password. */
export interface AdminInvitation {
  id: string;
  /** The account the link opens. */
  adminUserId: string;
  /** SHA-256 (hex) of the token. The token only travels in the email. */
  tokenHash: string;
  expiresAt: Date;
  /** When it was accepted; a used link never serves again. */
  usedAt: Date | null;
  /** When "Reenviar invitación" replaced it. */
  revokedAt: Date | null;
  createdAt: Date;
}

/** What is needed to store a new link (always unused and not revoked). */
export type NewAdminInvitation = Omit<
  AdminInvitation,
  'id' | 'usedAt' | 'revokedAt'
>;

/** What the owner of the system sees of the invitation of a business. */
export interface InvitationStatus {
  /** True until the admin accepts it. */
  pending: boolean;
  /** When the link in force expires; null when nothing is pending. */
  expiresAt: Date | null;
}

/** The link of a new invitation: it expires 7 days after `now`. */
export function newAdminInvitation(
  adminUserId: string,
  tokenHash: string,
  now: Date,
): NewAdminInvitation {
  return {
    adminUserId,
    tokenHash,
    createdAt: now,
    expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
  };
}

/** Whether a link may still be accepted at `now`: unused, not revoked and not expired. */
export function isInvitationUsable(
  invitation: Pick<AdminInvitation, 'expiresAt' | 'usedAt' | 'revokedAt'>,
  now: Date,
): boolean {
  return (
    invitation.usedAt === null &&
    invitation.revokedAt === null &&
    invitation.expiresAt.getTime() > now.getTime()
  );
}

/**
 * The invitation of a business from all its links: pending until one is accepted, with the expiry
 * of the latest link that was not revoked (it may be in the past: the owner sends another).
 */
export function invitationStatusOf(
  invitations: readonly AdminInvitation[],
): InvitationStatus {
  if (
    invitations.length === 0 ||
    invitations.some((invitation) => invitation.usedAt !== null)
  ) {
    return { pending: false, expiresAt: null };
  }
  const inForce = invitations
    .filter((invitation) => invitation.revokedAt === null)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  return { pending: true, expiresAt: inForce ? inForce.expiresAt : null };
}
