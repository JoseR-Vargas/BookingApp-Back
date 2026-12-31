import { EnvVerificationPolicy } from './env-verification-policy';

describe('EnvVerificationPolicy (specs 35 and 51)', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });
  const mode = () => new EnvVerificationPolicy().mode();

  it('is the trial with no card and a confirmed email when nothing is set (spec 51)', () => {
    delete process.env.SIGNUP_TRIAL;
    delete process.env.EMAIL_VERIFICATION;
    expect(mode()).toBe('email');
  });

  it('keeps the trial with a card only when SIGNUP_TRIAL=card is set explicitly', () => {
    process.env.SIGNUP_TRIAL = 'card';
    delete process.env.EMAIL_VERIFICATION;
    expect(mode()).toBe('card');
  });

  it.each(['card', 'email', 'off', ' EMAIL '])(
    'takes SIGNUP_TRIAL=%s',
    (value) => {
      process.env.SIGNUP_TRIAL = value;
      expect(mode()).toBe(value.trim().toLowerCase());
    },
  );

  it('keeps EMAIL_VERIFICATION=off of the spec 34 meaning off, and ignores a value it does not know', () => {
    delete process.env.SIGNUP_TRIAL;
    process.env.EMAIL_VERIFICATION = 'off';
    expect(mode()).toBe('off');
    process.env.SIGNUP_TRIAL = 'nonsense';
    process.env.EMAIL_VERIFICATION = 'on';
    expect(mode()).toBe('email');
  });

  it('lets SIGNUP_TRIAL win over EMAIL_VERIFICATION', () => {
    process.env.SIGNUP_TRIAL = 'email';
    process.env.EMAIL_VERIFICATION = 'off';
    expect(mode()).toBe('email');
  });
});
