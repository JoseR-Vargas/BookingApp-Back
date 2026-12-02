import {
  TRIAL_EMAIL_RELEASE_USAGE,
  TrialEmailReleaseDeps,
  releaseTrialEmail,
} from './trial-email-cli';

const deps = (
  taken: string[],
): TrialEmailReleaseDeps & { released: string[] } => {
  const released: string[] = [];
  return {
    released,
    has: (canonical) => Promise.resolve(taken.includes(canonical)),
    release: (canonical) => {
      released.push(canonical);
      return Promise.resolve();
    },
  };
};

describe('trial-email:release (spec 35)', () => {
  it('frees the mailbox, whichever way it is spelled', async () => {
    const d = deps(['uruguay2026test@gmail.com']);
    const result = await releaseTrialEmail(
      { email: 'Uruguay.2026.Test+x@gmail.com' },
      d,
    );
    expect(result.code).toBe(0);
    expect(d.released).toEqual(['uruguay2026test@gmail.com']);
    expect(result.message).toContain('uruguay2026test@gmail.com');
  });

  it('says so, and changes nothing, when the mailbox was not taken', async () => {
    const d = deps([]);
    const result = await releaseTrialEmail({ email: 'a@empresa.com' }, d);
    expect(result.code).toBe(1);
    expect(result.message).toContain('no tenía');
    expect(d.released).toEqual([]);
  });

  it('prints the usage when the email is missing or is not an email', async () => {
    const d = deps(['x@y.co']);
    expect(await releaseTrialEmail({}, d)).toEqual({
      code: 1,
      message: TRIAL_EMAIL_RELEASE_USAGE,
    });
    expect((await releaseTrialEmail({ email: 'nope' }, d)).code).toBe(1);
    expect(d.released).toEqual([]);
  });
});
