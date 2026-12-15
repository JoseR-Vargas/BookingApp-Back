import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import { Result, ok } from '../../../shared/domain/result';
import { normalizeEmail } from '../../domain/admin-user.rules';
import { newPasswordReset } from '../../domain/password-reset';
import { ADMIN_USER_READER, AdminUserReader } from '../ports/admin-user.reader';
import {
  PASSWORD_RESET_ISSUER,
  PASSWORD_RESET_MAILER,
  PasswordResetIssuer,
  PasswordResetMailer,
} from '../ports/password-reset.ports';
import { SESSION_TOKENS, SessionTokens } from '../ports/session-tokens.port';

/**
 * "I forgot my password" (spec 42). An active account of the business in force gets a new link by
 * mail and loses the earlier ones; an unknown, malformed or inactive one gets nothing. The answer
 * is the same in every case, so it never says which emails have an account.
 */
@Injectable()
export class RequestPasswordResetUseCase {
  constructor(
    @Inject(ADMIN_USER_READER) private readonly users: AdminUserReader,
    @Inject(PASSWORD_RESET_ISSUER) private readonly links: PasswordResetIssuer,
    @Inject(PASSWORD_RESET_MAILER) private readonly mailer: PasswordResetMailer,
    @Inject(SESSION_TOKENS) private readonly tokens: SessionTokens,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(email: unknown): Promise<Result<void>> {
    const normalized = normalizeEmail(email);
    if (!normalized.ok) return ok(undefined);
    const found = await this.users.findCredentialsByEmail(normalized.value);
    if (!found || !found.user.active) return ok(undefined);

    const { token, tokenHash } = this.tokens.issue();
    await this.links.invalidateAllOfUser(found.user.id);
    await this.links.create(
      newPasswordReset(found.user.id, tokenHash, this.clock.now()),
    );
    this.mailer.send({
      to: found.user.email,
      adminName: found.user.name,
      token,
    });
    return ok(undefined);
  }
}
