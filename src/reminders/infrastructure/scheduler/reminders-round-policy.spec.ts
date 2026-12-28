import {
  DEFAULT_REMINDERS_ROUND_BUDGET_MS,
  MAX_REMINDERS_ROUND_BUDGET_MS,
  REMINDERS_ROUND_LEASE_MS,
  remindersRoundPolicy,
} from './reminders-round-policy';

describe('remindersRoundPolicy (spec 46)', () => {
  it('spends 8 seconds per round and holds a 60 seconds lease by default', () => {
    expect(DEFAULT_REMINDERS_ROUND_BUDGET_MS).toBe(8000);
    expect(REMINDERS_ROUND_LEASE_MS).toBe(60_000);
    expect(remindersRoundPolicy({})).toEqual({
      budgetMs: 8000,
      leaseMs: 60_000,
    });
  });

  it('reads the budget from REMINDERS_ROUND_BUDGET_MS', () => {
    expect(
      remindersRoundPolicy({ REMINDERS_ROUND_BUDGET_MS: '5000' }).budgetMs,
    ).toBe(5000);
  });

  it.each(['nope', '-1', ''])('ignores an invalid budget (%s)', (raw) => {
    expect(
      remindersRoundPolicy({ REMINDERS_ROUND_BUDGET_MS: raw }).budgetMs,
    ).toBe(8000);
  });

  it('caps the budget below the lease, so a lease never expires mid-round', () => {
    const policy = remindersRoundPolicy({
      REMINDERS_ROUND_BUDGET_MS: '120000',
    });
    expect(policy.budgetMs).toBeLessThan(REMINDERS_ROUND_LEASE_MS);
    expect(policy.budgetMs).toBe(MAX_REMINDERS_ROUND_BUDGET_MS);
  });
});
