// ===== OWNER OF THE PLATFORM =====
// The one account that runs the whole installation (spec 27). It belongs to
// the platform, not to any business, so it carries no `tenantId`.

export interface OwnerUser {
  id: string;
  /** Lowercase. */
  email: string;
  createdAt: Date;
}

/** An owner with the hash of its password. It never leaves the application layer. */
export interface OwnerCredentials {
  user: OwnerUser;
  passwordHash: string;
}

export interface NewOwnerUser {
  email: string;
  passwordHash: string;
  createdAt: Date;
}

export interface OwnerSession {
  ownerId: string;
  /** SHA-256 of the token. The plain token only goes to the browser. */
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
}
