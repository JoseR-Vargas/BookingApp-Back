import { OWNER_LOGIN_LIMIT, ownerLoginLimit } from './owner.module';

describe('ownerLoginLimit', () => {
  it('is 5 attempts per 15 minutes by default', () => {
    expect(ownerLoginLimit({})).toEqual({ max: 5, windowMs: 15 * 60 * 1000 });
    expect(OWNER_LOGIN_LIMIT.max).toBe(5);
  });

  it('takes the maximum from OWNER_LOGIN_LIMIT_MAX and ignores a bad value', () => {
    expect(ownerLoginLimit({ OWNER_LOGIN_LIMIT_MAX: '1000' }).max).toBe(1000);
    expect(ownerLoginLimit({ OWNER_LOGIN_LIMIT_MAX: 'x' }).max).toBe(5);
    expect(ownerLoginLimit({ OWNER_LOGIN_LIMIT_MAX: '0' }).max).toBe(5);
  });
});
