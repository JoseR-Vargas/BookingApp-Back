import {
  NewOwnerUser,
  OwnerCredentials,
  OwnerUser,
} from '../../domain/owner-user';

/** Reads owner accounts. */
export interface OwnerUserReader {
  findCredentialsByEmail(email: string): Promise<OwnerCredentials | null>;
  findById(id: string): Promise<OwnerUser | null>;
}

/** Creates owner accounts. */
export interface OwnerUserWriter {
  /** The new account, or null when the email already belongs to one. */
  create(input: NewOwnerUser): Promise<OwnerUser | null>;
}

export const OWNER_USER_READER = Symbol('OWNER_USER_READER');
export const OWNER_USER_WRITER = Symbol('OWNER_USER_WRITER');
