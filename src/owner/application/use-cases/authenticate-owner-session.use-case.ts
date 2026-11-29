import { Inject, Injectable } from '@nestjs/common';
import { InvalidSessionError } from '../../../auth/domain/admin-user.errors';
import {
  SESSION_TOKENS,
  SessionTokens,
} from '../../../auth/application/ports/session-tokens.port';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import { Result, err, ok } from '../../../shared/domain/result';
import { OwnerUser } from '../../domain/owner-user';
import {
  OWNER_SESSION_READER,
  OwnerSessionReader,
} from '../ports/owner-session.ports';
import { OWNER_USER_READER, OwnerUserReader } from '../ports/owner-user.ports';

/** The owner behind a session token. A missing, expired or orphan session is one error. */
@Injectable()
export class AuthenticateOwnerSessionUseCase {
  constructor(
    @Inject(OWNER_SESSION_READER) private readonly sessions: OwnerSessionReader,
    @Inject(OWNER_USER_READER) private readonly users: OwnerUserReader,
    @Inject(SESSION_TOKENS) private readonly tokens: SessionTokens,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(token: string | undefined): Promise<Result<OwnerUser>> {
    if (!token) return err(new InvalidSessionError());
    const session = await this.sessions.findByTokenHash(
      this.tokens.hash(token),
    );
    if (!session || session.expiresAt.getTime() <= this.clock.now().getTime()) {
      return err(new InvalidSessionError());
    }
    const user = await this.users.findById(session.ownerId);
    return user ? ok(user) : err(new InvalidSessionError());
  }
}
