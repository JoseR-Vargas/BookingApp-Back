import { OwnerSession } from '../../domain/owner-user';

export interface OwnerSessionReader {
  findByTokenHash(tokenHash: string): Promise<OwnerSession | null>;
}

export interface OwnerSessionWriter {
  create(session: OwnerSession): Promise<void>;
  revokeByTokenHash(tokenHash: string): Promise<void>;
}

export const OWNER_SESSION_READER = Symbol('OWNER_SESSION_READER');
export const OWNER_SESSION_WRITER = Symbol('OWNER_SESSION_WRITER');
/** The limiter of the owner login: the shared `RateLimiter` port, its own instance. */
export const OWNER_LOGIN_LIMITER = Symbol('OWNER_LOGIN_LIMITER');
