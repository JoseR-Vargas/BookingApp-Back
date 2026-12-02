// ===== PORT: IS THE ONE-TRIAL RULE ON? =====
// How a new business earns its trial. It is `card` by default (spec 35); `off` only in development and tests.
//   card  - the gateway takes a card and gives the free trial; one trial per mailbox.
//   email - the trial with no card: the owner confirms the email (spec 34); one trial per mailbox.
//   off   - nothing is asked: no card, no confirmation, no registry.

export type SignupTrialMode = 'card' | 'email' | 'off';

export interface VerificationPolicy {
  mode(): SignupTrialMode;
}

export const VERIFICATION_POLICY = Symbol('VERIFICATION_POLICY');
