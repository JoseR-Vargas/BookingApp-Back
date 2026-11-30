// ===== PORT: THE EMAIL OF CONFIRMATION =====
// Sends the link that confirms the email of an owner (spec 34).

export interface VerificationMessage {
  to: string;
  adminName: string;
  businessName: string;
  /** The plain token. The adapter builds the link with the public address of the app. */
  token: string;
}

export interface VerificationMailer {
  /** NEVER rejects: when the mail is not configured or fails it only logs, and the owner can ask again. */
  send(message: VerificationMessage): Promise<void>;
}

export const VERIFICATION_MAILER = Symbol('VERIFICATION_MAILER');
