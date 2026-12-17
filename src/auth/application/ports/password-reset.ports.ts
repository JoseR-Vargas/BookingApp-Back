// ===== PUERTOS DEL CAMBIO DE CONTRASEÑA POR MAIL =====
// The links to change a password (spec 42), split per consumer: asking for a link issues one,
// changing the password redeems it. Both act on the business in force.
import { NewPasswordReset, PasswordReset } from '../../domain/password-reset';

/** Issues links (`RequestPasswordResetUseCase`). */
export interface PasswordResetIssuer {
  /** Stores a new, unused link. */
  create(reset: NewPasswordReset): Promise<void>;
  /** Makes every earlier link of the account unusable. */
  invalidateAllOfUser(userId: string): Promise<void>;
}

/** Redeems links (`ResetAdminPasswordUseCase`). */
export interface PasswordResetRedeemer {
  /** The link stored under `tokenHash` in the business in force, or null. */
  findByTokenHash(tokenHash: string): Promise<PasswordReset | null>;
  /**
   * Marks the link used, atomically: true for the one call that marked it, false when it was
   * already used or does not exist.
   */
  markUsed(id: string, at: Date): Promise<boolean>;
}

export const PASSWORD_RESET_ISSUER = Symbol('PASSWORD_RESET_ISSUER');
export const PASSWORD_RESET_REDEEMER = Symbol('PASSWORD_RESET_REDEEMER');

/** What the mail of the link carries. */
export interface PasswordResetMessage {
  to: string;
  adminName: string;
  /** The plain token: it only travels in the link of the mail. */
  token: string;
}

/**
 * Mails the link. It returns at once and never fails: the answer of the request must not wait for
 * the mail, or its timing would tell whether the account exists. A mail that cannot leave is logged.
 */
export interface PasswordResetMailer {
  send(message: PasswordResetMessage): void;
}

export const PASSWORD_RESET_MAILER = Symbol('PASSWORD_RESET_MAILER');
