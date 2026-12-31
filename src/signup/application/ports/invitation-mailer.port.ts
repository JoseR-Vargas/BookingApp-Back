// ===== PORT: THE EMAIL OF THE INVITATION =====
// Sends the link that lets the admin of a business created by the owner of the system choose its
// password (spec 51).

export interface InvitationMessage {
  to: string;
  adminName: string;
  businessName: string;
  /** The business of the link: the page lives under `/n/<slug>/activar`. */
  tenantSlug: string;
  /** The plain token. The adapter builds the link with the public address of the app. */
  token: string;
}

export interface InvitationMailer {
  /**
   * Whether the email left. NEVER rejects: when the mail is not configured or fails it logs and answers
   * false, the business stays created and the owner of the system sends the invitation again.
   */
  send(message: InvitationMessage): Promise<boolean>;
}

export const INVITATION_MAILER = Symbol('INVITATION_MAILER');
