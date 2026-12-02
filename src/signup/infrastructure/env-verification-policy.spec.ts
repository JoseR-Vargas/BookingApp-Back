import { EnvVerificationPolicy } from './env-verification-policy';

describe('EnvVerificationPolicy (spec 35)', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });
  const mode = () => new EnvVerificationPolicy().mode();

  it('is the trial with a card when nothing is set', () => {
    delete process.env.SIGNUP_TRIAL;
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
    expect(mode()).toBe('card');
  });

  it('lets SIGNUP_TRIAL win over EMAIL_VERIFICATION', () => {
    process.env.SIGNUP_TRIAL = 'email';
    process.env.EMAIL_VERIFICATION = 'off';
    expect(mode()).toBe('email');
  });
});
