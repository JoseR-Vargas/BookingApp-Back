import {
  OwnerSessionReader,
  OwnerSessionWriter,
} from '../../../application/ports/owner-session.ports';
import {
  OwnerUserReader,
  OwnerUserWriter,
} from '../../../application/ports/owner-user.ports';
import {
  NewOwnerUser,
  OwnerCredentials,
  OwnerSession,
  OwnerUser,
} from '../../../domain/owner-user';

/** Owner accounts in memory: the adapter the tests swap in. */
export class InMemoryOwnerUserRepository
  implements OwnerUserReader, OwnerUserWriter
{
  private readonly rows: OwnerCredentials[] = [];
  private next = 1;

  findCredentialsByEmail(email: string): Promise<OwnerCredentials | null> {
    return Promise.resolve(
      this.rows.find((row) => row.user.email === email) ?? null,
    );
  }

  findById(id: string): Promise<OwnerUser | null> {
    return Promise.resolve(
      this.rows.find((row) => row.user.id === id)?.user ?? null,
    );
  }

  create(input: NewOwnerUser): Promise<OwnerUser | null> {
    if (this.rows.some((row) => row.user.email === input.email)) {
      return Promise.resolve(null);
    }
    const user: OwnerUser = {
      id: `owner-${this.next++}`,
      email: input.email,
      createdAt: input.createdAt,
    };
    this.rows.push({ user, passwordHash: input.passwordHash });
    return Promise.resolve(user);
  }
}

/** Owner sessions in memory. */
export class InMemoryOwnerSessionRepository
  implements OwnerSessionReader, OwnerSessionWriter
{
  readonly rows: OwnerSession[] = [];

  findByTokenHash(tokenHash: string): Promise<OwnerSession | null> {
    return Promise.resolve(
      this.rows.find((row) => row.tokenHash === tokenHash) ?? null,
    );
  }

  create(session: OwnerSession): Promise<void> {
    this.rows.push(session);
    return Promise.resolve();
  }

  revokeByTokenHash(tokenHash: string): Promise<void> {
    const at = this.rows.findIndex((row) => row.tokenHash === tokenHash);
    if (at >= 0) this.rows.splice(at, 1);
    return Promise.resolve();
  }
}
