// ===== PUERTO: CANDADO DE LA RONDA DE RECORDATORIOS =====
// Only one round of reminders runs at a time, across every instance of the
// backend (spec 46). The lock is a lease: a round that dies without releasing
// it frees it once the lease is over. It also keeps the cursor: the business
// the next round starts with.

/** A lease that was taken: who holds it and where the round starts. */
export interface ReminderRoundLease {
  /** Identifies the holder, so only it can release the lease. */
  token: string;
  /** The first business of this round, or null to start from the first one. */
  cursorTenantId: string | null;
}

export interface ReminderRoundLock {
  /** Takes the lease until `now + leaseMs`, or answers null when another round holds it. */
  acquire(now: Date, leaseMs: number): Promise<ReminderRoundLease | null>;
  /** Frees the lease of `token` and keeps the business the next round starts with. */
  release(
    token: string,
    cursorTenantId: string | null,
    now: Date,
  ): Promise<void>;
}

export const REMINDER_ROUND_LOCK = Symbol('REMINDER_ROUND_LOCK');

/** How long a round may take and how long its lease lasts. */
export interface RemindersRoundPolicy {
  /** No new business starts once this many milliseconds have passed. */
  budgetMs: number;
  /** How long the lease lasts when the round never releases it. */
  leaseMs: number;
}

export const REMINDERS_ROUND_POLICY = Symbol('REMINDERS_ROUND_POLICY');

/** What a round tells the operator about each business (the logs live in infrastructure). */
export interface RemindersRoundLog {
  done(
    slug: string,
    sent: number,
    failed: number,
    skipped: string | null,
  ): void;
  failed(slug: string, message: string): void;
}

export const REMINDERS_ROUND_LOG = Symbol('REMINDERS_ROUND_LOG');
