import { Inject, Injectable } from '@nestjs/common';
import {
  SESSION_TOKENS,
  SessionTokens,
} from '../../../auth/application/ports/session-tokens.port';
import {
  OWNER_SESSION_WRITER,
  OwnerSessionWriter,
} from '../ports/owner-session.ports';

/** Ends a session. A token that matches nothing is not an error. */
@Injectable()
export class LogoutOwnerUseCase {
  constructor(
    @Inject(OWNER_SESSION_WRITER) private readonly sessions: OwnerSessionWriter,
    @Inject(SESSION_TOKENS) private readonly tokens: SessionTokens,
  ) {}

  async execute(token: string): Promise<void> {
    await this.sessions.revokeByTokenHash(this.tokens.hash(token));
  }
}
