import { Inject, Injectable } from '@nestjs/common';
import { InvalidCredentialsError } from '../../../auth/domain/admin-user.errors';
import {
  MAX_PASSWORD_LENGTH,
  SESSION_TTL_MS,
  normalizeEmail,
} from '../../../auth/domain/admin-user.rules';
import {
  PASSWORD_HASHER,
  PasswordHasher,
} from '../../../auth/application/ports/password-hasher.port';
import {
  SESSION_TOKENS,
  SessionTokens,
} from '../../../auth/application/ports/session-tokens.port';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import { Result, err, ok } from '../../../shared/domain/result';
import { OwnerUser } from '../../domain/owner-user';
import {
  OWNER_SESSION_WRITER,
  OwnerSessionWriter,
} from '../ports/owner-session.ports';
import { OWNER_USER_READER, OwnerUserReader } from '../ports/owner-user.ports';

export interface OwnerLoginOutcome {
  user: OwnerUser;
  token: string;
  expiresAt: Date;
}

/**
 * Opens a session for the owner. Every failure (unknown email, wrong password,
 * malformed input) is the same error and does the same work, so neither the
 * message nor the timing says which one.
 */
@Injectable()
export class LoginOwnerUseCase {
  constructor(
    @Inject(OWNER_USER_READER) private readonly users: OwnerUserReader,
    @Inject(OWNER_SESSION_WRITER) private readonly sessions: OwnerSessionWriter,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(SESSION_TOKENS) private readonly tokens: SessionTokens,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(command: {
    email: unknown;
    password: unknown;
  }): Promise<Result<OwnerLoginOutcome>> {
    const email = normalizeEmail(command.email);
    const password =
      typeof command.password === 'string' &&
      command.password.length <= MAX_PASSWORD_LENGTH
        ? command.password
        : '';
    const found = email.ok
      ? await this.users.findCredentialsByEmail(email.value)
      : null;
    const matches = await this.hasher.verify(
      password,
      found?.passwordHash ?? null,
    );
    if (!found || !matches) return err(new InvalidCredentialsError());

    const now = this.clock.now();
    const { token, tokenHash } = this.tokens.issue();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    await this.sessions.create({
      ownerId: found.user.id,
      tokenHash,
      createdAt: now,
      expiresAt,
    });
    return ok({ user: found.user, token, expiresAt });
  }
}
