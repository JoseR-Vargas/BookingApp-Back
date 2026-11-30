// ===== PORT: THE EMAILS THAT ALREADY TOOK A TRIAL =====
// One trial per mailbox (spec 34). It lives apart from the businesses on purpose: deleting a
// business must not give its mailbox another trial.

export interface TrialEmailRegistry {
  /** Takes the mailbox for `tenantSlug`. False when it was already taken. */
  claim(canonicalEmail: string, tenantSlug: string): Promise<boolean>;
  /** Gives it back: the signup that took it failed before a business existed. */
  release(canonicalEmail: string): Promise<void>;
}

export const TRIAL_EMAIL_REGISTRY = Symbol('TRIAL_EMAIL_REGISTRY');
