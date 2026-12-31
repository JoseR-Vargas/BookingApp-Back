// ===== CASO DE USO: CONFIRMAR EL CORREO =====
// The owner opens the link of the email (spec 34): the business opens to the public and its 21 days of
// trial start counting from now. The link is single use and lasts 48 hours.
import { Inject, Injectable } from '@nestjs/common';
import {
  SESSION_TOKENS,
  SessionTokens,
} from '../../../auth/application/ports/session-tokens.port';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import { Result, err, ok } from '../../../shared/domain/result';
import { TenantService } from '../../../tenancy/application/tenant.service';
import { InvalidVerificationLink } from '../../domain/verification.errors';
import {
  EMAIL_VERIFICATION_STORE,
  EmailVerificationStore,
} from '../ports/email-verification-store.port';
import { ConfirmBusinessEmailUseCase } from './confirm-business-email.use-case';

@Injectable()
export class VerifyEmailUseCase {
  constructor(
    @Inject(EMAIL_VERIFICATION_STORE)
    private readonly store: EmailVerificationStore,
    private readonly tenants: TenantService,
    private readonly confirm: ConfirmBusinessEmailUseCase,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(SESSION_TOKENS) private readonly tokens: SessionTokens,
  ) {}

  async execute(token: unknown): Promise<Result<{ slug: string }>> {
    if (typeof token !== 'string' || token === '') {
      return err(new InvalidVerificationLink());
    }
    const now = this.clock.now();
    const link = await this.store.findByTokenHash(this.tokens.hash(token));
    if (!link || link.expiresAt.getTime() <= now.getTime()) {
      return err(new InvalidVerificationLink());
    }
    const resolved = await this.tenants.resolve(link.tenantSlug);
    if (!resolved.ok) return err(new InvalidVerificationLink());
    const tenant = resolved.value;

    await this.confirm.execute(tenant);
    await this.store.deleteFor(tenant.slug);
    return ok({ slug: tenant.slug });
  }
}
