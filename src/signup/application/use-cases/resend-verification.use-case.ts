// ===== CASO DE USO: ENVIAR OTRA VEZ EL ENLACE =====
// The owner did not get the email (spec 34). A new link replaces the old one; at most 3 an hour per
// business. It runs INSIDE the scope of the business of the panel.
import { Inject, Injectable } from '@nestjs/common';
import { RateLimiter } from '../../../shared/application/rate-limiter.port';
import {
  TENANT_CONTEXT,
  TenantContext,
} from '../../../shared/application/tenant-context.port';
import { DomainError } from '../../../shared/domain/domain-error';
import { Result, err, ok } from '../../../shared/domain/result';
import { TenantService } from '../../../tenancy/application/tenant.service';
import {
  EmailAlreadyVerified,
  VERIFICATION_MESSAGES,
} from '../../domain/verification.errors';
import { IssueEmailVerificationUseCase } from './issue-email-verification.use-case';

/** The limiter of the "send it again" of the panel: its own instance of the shared port. */
export const RESEND_LIMITER = Symbol('RESEND_LIMITER');

@Injectable()
export class ResendVerificationUseCase {
  constructor(
    private readonly tenants: TenantService,
    @Inject(TENANT_CONTEXT) private readonly context: TenantContext,
    private readonly issue: IssueEmailVerificationUseCase,
    @Inject(RESEND_LIMITER) private readonly limiter: RateLimiter,
  ) {}

  async execute(input: {
    email: string;
    adminName: string;
  }): Promise<Result<true>> {
    const slug = this.context.current().slug;
    const resolved = await this.tenants.resolve(slug);
    if (!resolved.ok) return resolved;
    const tenant = resolved.value;
    if (tenant.emailVerifiedAt !== null) return err(new EmailAlreadyVerified());
    if (!(await this.limiter.tryConsume(slug))) {
      return err(new TooManyVerificationLinks());
    }
    await this.issue.execute({
      tenantSlug: slug,
      to: input.email,
      adminName: input.adminName,
      businessName: tenant.name,
    });
    return ok(true);
  }
}

/** Too many links asked for: 429 at the edge. */
export class TooManyVerificationLinks extends DomainError {
  constructor() {
    super('unavailable', VERIFICATION_MESSAGES.tooManyResends);
  }
}
