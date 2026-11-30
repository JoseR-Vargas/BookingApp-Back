// ===== CASO DE USO: ENVIAR EL ENLACE DE CONFIRMACIÓN =====
// A new token for the business, valid 48 hours, replacing the one it had, and the email that carries it
// (spec 34). Used by the signup and by the "send it again" of the panel.
import { Inject, Injectable } from '@nestjs/common';
import {
  SESSION_TOKENS,
  SessionTokens,
} from '../../../auth/application/ports/session-tokens.port';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import {
  EMAIL_VERIFICATION_STORE,
  EmailVerificationStore,
} from '../ports/email-verification-store.port';
import {
  VERIFICATION_MAILER,
  VerificationMailer,
} from '../ports/verification-mailer.port';

/** How long a link lasts. */
export const VERIFICATION_TTL_MS = 48 * 60 * 60 * 1000;

@Injectable()
export class IssueEmailVerificationUseCase {
  constructor(
    @Inject(EMAIL_VERIFICATION_STORE)
    private readonly store: EmailVerificationStore,
    @Inject(VERIFICATION_MAILER) private readonly mailer: VerificationMailer,
    @Inject(SESSION_TOKENS) private readonly tokens: SessionTokens,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(input: {
    tenantSlug: string;
    to: string;
    adminName: string;
    businessName: string;
  }): Promise<void> {
    const { token, tokenHash } = this.tokens.issue();
    await this.store.save({
      tenantSlug: input.tenantSlug,
      tokenHash,
      expiresAt: new Date(this.clock.now().getTime() + VERIFICATION_TTL_MS),
    });
    await this.mailer.send({
      to: input.to,
      adminName: input.adminName,
      businessName: input.businessName,
      token,
    });
  }
}
