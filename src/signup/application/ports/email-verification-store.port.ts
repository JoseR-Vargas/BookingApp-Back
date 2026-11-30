// ===== PORT: THE LINKS OF CONFIRMATION =====
// What is kept of a link sent to confirm an email (spec 34): the hash of its token, never the token.

export interface EmailVerification {
  tenantSlug: string;
  /** SHA-256 of the token that travels in the email. */
  tokenHash: string;
  expiresAt: Date;
}

export interface EmailVerificationStore {
  /** Keeps the link of the business, replacing the one it had: a new link invalidates the old one. */
  save(verification: EmailVerification): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<EmailVerification | null>;
  /** Forgets the link of the business (it was used). */
  deleteFor(tenantSlug: string): Promise<void>;
}

export const EMAIL_VERIFICATION_STORE = Symbol('EMAIL_VERIFICATION_STORE');
