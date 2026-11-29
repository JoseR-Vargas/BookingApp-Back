// ===== PORT: IS THE OWNER LOGGED IN? =====
// The panel of the platform opens with the session of the owner account
// (spec 27). The platform does not know how that account is stored: it asks.

export interface OwnerSessionVerifier {
  /** Whether `sessionToken` is the live session of the owner. */
  isOwnerSession(sessionToken: string | undefined): Promise<boolean>;
}

export const OWNER_SESSION_VERIFIER = Symbol('OWNER_SESSION_VERIFIER');
