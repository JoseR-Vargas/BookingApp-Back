import * as mongoose from 'mongoose';

/**
 * Spec 42, S1: a filter with operators that comes from a request is treated as text. The option is
 * global, so it must be on as soon as the application module (where the connection is configured)
 * is loaded.
 */
describe('mongoose hardening (spec 42, S1)', () => {
  it('turns sanitizeFilter on when the application module loads', async () => {
    expect(mongoose.get('sanitizeFilter')).toBeFalsy();
    await import('../../../app.module');
    expect(mongoose.get('sanitizeFilter')).toBe(true);
  });

  it('wraps an operator that comes from data in $eq, but keeps a trusted one', () => {
    const filter = {
      email: { $gt: '' },
      date: mongoose.trusted({ $gte: '2026-01-01' }),
    };
    mongoose.sanitizeFilter(filter);
    expect(filter.email).toEqual({ $eq: { $gt: '' } });
    // `trusted` marks the object with a symbol key, so compare the visible keys only.
    expect(Object.entries(filter.date)).toEqual([['$gte', '2026-01-01']]);
  });
});
