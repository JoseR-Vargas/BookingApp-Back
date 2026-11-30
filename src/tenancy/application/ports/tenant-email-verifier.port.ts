// ===== PORT: THE OWNER CONFIRMED THE EMAIL =====
// A business created by the signup waits for its owner to confirm the email (spec 34). Kept apart from
// the manual actions of the owner of the system: other people write here.
import { Tenant } from '../../domain/tenant';

export interface TenantEmailVerifier {
  /** Marks the email as confirmed and starts the trial from now. Answers the business. */
  markEmailVerified(
    id: string,
    verifiedAt: Date,
    trialEndsAt: Date,
  ): Promise<Tenant>;
}

export const TENANT_EMAIL_VERIFIER = Symbol('TENANT_EMAIL_VERIFIER');
