// ===== PUERTO: BITÁCORA DEL DUEÑO =====
// What the owner of the system did by hand: a suspension, a reactivation, an
// extension of a trial, a change of plan or of country. It leaves a trace in the log of
// the system (spec 25).

/** The manual actions of the owner. */
export type PlatformAction =
  | 'suspend'
  | 'reactivate'
  | 'extend-trial'
  | 'change-plan'
  | 'change-country'
  | 'allow-resume'
  | 'delete'
  | 'add-business'
  | 'resend-invitation';

/** One manual action, with what it changed. */
export interface PlatformAuditEntry {
  /** The business the action was about. */
  businessId: string;
  /** What the owner did. */
  action: PlatformAction;
  /** The value before the change (plan, state or country); null when there was none. */
  from: string | null;
  /** The value after the change; null when there is none. */
  to: string | null;
  /** Extra detail for the log (the days added, the new deadline). */
  detail: string | null;
}

export interface PlatformAudit {
  /** Records a manual action of the owner in the log of the system. */
  record(entry: PlatformAuditEntry): Promise<void>;
}

export const PLATFORM_AUDIT = Symbol('PLATFORM_AUDIT');
