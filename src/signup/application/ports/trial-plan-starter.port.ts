// ===== PORT: THE PLAN OF THE TRIAL =====
// A new business tries a paid plan during its trial (spec 33). The signup does not know about plans:
// it asks for the trial to be set up. It runs INSIDE the scope of the new business.

export interface TrialPlanStarter {
  start(endsAt: Date): Promise<void>;
  /** The owner confirmed the email: the trial counts from now (spec 34). */
  restart(endsAt: Date): Promise<void>;
}

export const TRIAL_PLAN_STARTER = Symbol('TRIAL_PLAN_STARTER');
