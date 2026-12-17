// ===== ENLACE PARA CAMBIAR LA CONTRASEÑA =====
// A business account that forgot its password asks for a link by mail (spec 42). Only the hash of
// the token is kept; the link lasts 30 minutes and serves once.

/** A link lasts 30 minutes. */
export const PASSWORD_RESET_TTL_MS = 30 * 60_000;

/** A link to change the password of one account. Only the hash of its token is kept. */
export interface PasswordReset {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  /** When it was used; a used link never serves again. */
  usedAt: Date | null;
  createdAt: Date;
}

/** What is needed to store a new link (always unused). */
export type NewPasswordReset = Omit<PasswordReset, 'id' | 'usedAt'>;

/** Whether a link may still change the password at `now`: unused and not expired. */
export function isResetUsable(
  reset: Pick<PasswordReset, 'expiresAt' | 'usedAt'>,
  now: Date,
): boolean {
  return reset.usedAt === null && reset.expiresAt.getTime() > now.getTime();
}

/** The link of a new request: it expires 30 minutes after `now`. */
export function newPasswordReset(
  userId: string,
  tokenHash: string,
  now: Date,
): NewPasswordReset {
  return {
    userId,
    tokenHash,
    createdAt: now,
    expiresAt: new Date(now.getTime() + PASSWORD_RESET_TTL_MS),
  };
}
