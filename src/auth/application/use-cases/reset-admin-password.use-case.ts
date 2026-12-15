import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import { Result, err, ok } from '../../../shared/domain/result';
import { InvalidResetLinkError } from '../../domain/admin-user.errors';
import { validatePassword } from '../../domain/admin-user.rules';
import { isResetUsable } from '../../domain/password-reset';
import { ADMIN_USER_READER, AdminUserReader } from '../ports/admin-user.reader';
import {
  PASSWORD_RESET_REDEEMER,
  PasswordResetRedeemer,
} from '../ports/password-reset.ports';
import { SESSION_TOKENS, SessionTokens } from '../ports/session-tokens.port';
import { RotateAdminPasswordUseCase } from './rotate-admin-password.use-case';

export interface ResetPasswordCommand {
  token: string;
  password: unknown;
}

/**
 * Changes the password with the link of the mail (spec 42). The password is checked first, so a
 * short one changes nothing and the link keeps working. The link is claimed atomically, and the
 * change reuses `RotateAdminPasswordUseCase`, which closes every session of the account. No session
 * is opened: the person enters with the new password.
 */
@Injectable()
export class ResetAdminPasswordUseCase {
  constructor(
    @Inject(PASSWORD_RESET_REDEEMER)
    private readonly links: PasswordResetRedeemer,
    @Inject(ADMIN_USER_READER) private readonly users: AdminUserReader,
    @Inject(SESSION_TOKENS) private readonly tokens: SessionTokens,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly rotate: RotateAdminPasswordUseCase,
  ) {}

  async execute(command: ResetPasswordCommand): Promise<Result<void>> {
    const password = validatePassword(command.password);
    if (!password.ok) return password;

    const now = this.clock.now();
    const link = await this.links.findByTokenHash(
      this.tokens.hash(command.token),
    );
    if (!link || !isResetUsable(link, now)) {
      return err(new InvalidResetLinkError());
    }
    const user = await this.users.findById(link.userId);
    if (!user || !user.active) return err(new InvalidResetLinkError());
    if (!(await this.links.markUsed(link.id, now))) {
      return err(new InvalidResetLinkError());
    }

    const rotated = await this.rotate.execute(link.userId, password.value);
    return rotated.ok ? ok(undefined) : err(new InvalidResetLinkError());
  }
}
