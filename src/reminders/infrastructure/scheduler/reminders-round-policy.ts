// ===== POLÍTICA DE LA RONDA =====
// How long a round of reminders may take (spec 46). A serverless function of
// Vercel lives `maxDuration` seconds (10, see `vercel.json`): the round starts
// no new business after the budget, so it ends before the platform cuts it.

import { RemindersRoundPolicy } from '../../application/ports/reminder-round-lock.port';

/** No new business starts after 8 seconds when the environment does not say. */
export const DEFAULT_REMINDERS_ROUND_BUDGET_MS = 8000;

/** A round that dies without releasing the lock frees it after one minute. */
export const REMINDERS_ROUND_LEASE_MS = 60_000;

/**
 * The budget never reaches the lease: a round that outlived its lease could
 * overlap the next one and send a reminder twice.
 */
export const MAX_REMINDERS_ROUND_BUDGET_MS = REMINDERS_ROUND_LEASE_MS / 2;

/** The policy of the round, from the environment. */
export const remindersRoundPolicy = (
  env: NodeJS.ProcessEnv = process.env,
): RemindersRoundPolicy => {
  const raw = (env.REMINDERS_ROUND_BUDGET_MS ?? '').trim();
  const budget = Number(raw);
  return {
    budgetMs:
      raw !== '' && Number.isFinite(budget) && budget > 0
        ? Math.min(budget, MAX_REMINDERS_ROUND_BUDGET_MS)
        : DEFAULT_REMINDERS_ROUND_BUDGET_MS,
    leaseMs: REMINDERS_ROUND_LEASE_MS,
  };
};
