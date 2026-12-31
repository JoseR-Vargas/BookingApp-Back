// ===== CASO DE USO: TOMAR EL CORREO DE LA PRUEBA =====
// One trial per mailbox, without throwaway mailboxes (spec 34), for a business the owner of the
// system creates (spec 51). Off only in development and tests, like the signup.
import { Inject, Injectable } from '@nestjs/common';
import { Result, err, ok } from '../../../shared/domain/result';
import {
  canonicalEmail,
  isDisposableEmail,
} from '../../domain/trial-email.rules';
import {
  DisposableEmail,
  TrialEmailAlreadyUsed,
} from '../../domain/verification.errors';
import {
  TRIAL_EMAIL_REGISTRY,
  TrialEmailRegistry,
} from '../ports/trial-email-registry.port';
import {
  VERIFICATION_POLICY,
  VerificationPolicy,
} from '../ports/verification-policy.port';

/** The mailbox taken for a business, and how to give it back when creating the business fails. */
export interface ClaimedMailbox {
  release(): Promise<void>;
}

@Injectable()
export class ClaimTrialEmailUseCase {
  constructor(
    @Inject(VERIFICATION_POLICY) private readonly policy: VerificationPolicy,
    @Inject(TRIAL_EMAIL_REGISTRY) private readonly registry: TrialEmailRegistry,
  ) {}

  async execute(
    email: string,
    tenantSlug: string,
  ): Promise<Result<ClaimedMailbox>> {
    if (this.policy.mode() === 'off') {
      return ok({ release: () => Promise.resolve() });
    }
    if (isDisposableEmail(email)) return err(new DisposableEmail());
    const canonical = canonicalEmail(email);
    if (!(await this.registry.claim(canonical, tenantSlug))) {
      return err(new TrialEmailAlreadyUsed());
    }
    return ok({ release: () => this.registry.release(canonical) });
  }
}
