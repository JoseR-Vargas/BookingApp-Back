import { adminLoginIpLimit } from './auth.module';

describe('adminLoginIpLimit', () => {
  it('is 20 attempts per 15 minutes by default', () => {
    expect(adminLoginIpLimit({})).toEqual({ max: 20, windowMs: 15 * 60_000 });
  });

  it('takes the maximum from ADMIN_LOGIN_IP_LIMIT_MAX and ignores a bad value', () => {
    expect(adminLoginIpLimit({ ADMIN_LOGIN_IP_LIMIT_MAX: '1000' }).max).toBe(
      1000,
    );
    expect(adminLoginIpLimit({ ADMIN_LOGIN_IP_LIMIT_MAX: 'x' }).max).toBe(20);
    expect(adminLoginIpLimit({ ADMIN_LOGIN_IP_LIMIT_MAX: '0' }).max).toBe(20);
  });

  it.each([
    [undefined, 20],
    ['', 20],
    [' ', 20],
    ['-5', 20],
    ['2.5', 20],
    ['NaN', 20],
    ['Infinity', 20],
    ['0', 20],
    ['1', 1],
    ['30', 30],
  ])('ADMIN_LOGIN_IP_LIMIT_MAX %p gives a maximum of %p', (value, max) => {
    const env = value === undefined ? {} : { ADMIN_LOGIN_IP_LIMIT_MAX: value };
    expect(adminLoginIpLimit(env)).toEqual({ max, windowMs: 15 * 60_000 });
  });
});
