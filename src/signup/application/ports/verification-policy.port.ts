// ===== PORT: IS THE ONE-TRIAL RULE ON? =====
// The confirmation of the email and the one trial per mailbox (spec 34). It is on by default; it is
// turned off only in development and tests, where there is no mail to confirm.

export interface VerificationPolicy {
  enforced(): boolean;
}

export const VERIFICATION_POLICY = Symbol('VERIFICATION_POLICY');
