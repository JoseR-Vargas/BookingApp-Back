import { NodeSessionTokens } from '../../../auth/infrastructure/crypto/node-session-tokens';
import { TenantService } from '../../../tenancy/application/tenant.service';
import { buildSignup, NOW } from '../../signup.testing';
import { ConfirmBusinessEmailUseCase } from './confirm-business-email.use-case';
import { ResendVerificationUseCase } from './resend-verification.use-case';
import { VerifyEmailUseCase } from './verify-email.use-case';

const DAY = 24 * 60 * 60 * 1000;

async function setup() {
  const app = buildSignup();
  const verified: { id: string; at: Date; endsAt: Date }[] = [];
  const invalidated: string[] = [];
  const time = { now: NOW };
  const tenants = new TenantService(app.tenants, app.tenants, {
    now: () => time.now,
  });
  const clockNow = { now: () => time.now };
  const verify = new VerifyEmailUseCase(
    app.verifications,
    tenants,
    new ConfirmBusinessEmailUseCase(
      app.context,
      app.trialPlans,
      {
        markEmailVerified: (id, at, endsAt) => {
          verified.push({ id, at, endsAt });
          const row = app.tenants.rows.find((t) => t.id === id)!;
          row.emailVerifiedAt = at;
          row.trialEndsAt = endsAt;
          return Promise.resolve(row);
        },
      },
      { invalidate: (slug) => invalidated.push(slug) },
      clockNow,
    ),
    clockNow,
    new NodeSessionTokens(),
  );
  await app.useCase.execute({
    businessName: 'Barbería Sur',
    adminName: 'Ana',
    email: 'ana@example.com',
    password: 'a-long-password',
  });
  return { app, verify, verified, invalidated, time, tenants };
}

describe('VerifyEmailUseCase (spec 34)', () => {
  it('confirms the email, starts the 21 days from now and forgets the link', async () => {
    const { app, verify, verified, invalidated, time } = await setup();
    time.now = new Date(NOW.getTime() + 2 * 60 * 60 * 1000);
    const token = app.verificationMails.sent[0].token;

    const result = await verify.execute(token);

    expect(result).toEqual({ ok: true, value: { slug: 'barberia-sur' } });
    const endsAt = new Date(time.now.getTime() + 21 * DAY);
    expect(verified).toEqual([
      { id: expect.any(String), at: time.now, endsAt },
    ]);
    // The subscription of the trial is restarted inside the business, with the same end.
    expect(app.trialPlans.restarted).toEqual([
      { businessId: verified[0].id, endsAt },
    ]);
    expect(invalidated).toEqual(['barberia-sur']);
    expect(app.verifications.rows).toEqual([]);
  });

  it('is single use: the same link twice does not verify again', async () => {
    const { app, verify } = await setup();
    const token = app.verificationMails.sent[0].token;
    expect((await verify.execute(token)).ok).toBe(true);
    const again = await verify.execute(token);
    expect(again.ok).toBe(false);
    if (!again.ok)
      expect(again.error.message).toBe(
        'El enlace no es válido o ya venció. Pide uno nuevo desde tu panel.',
      );
  });

  it.each([
    ['an invented token', 'nope'],
    ['an empty token', ''],
    ['no token', undefined],
    ['a number', 42],
  ])('refuses %s and verifies nothing', async (_name, token) => {
    const { verify, verified } = await setup();
    const result = await verify.execute(token as string);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe('validation');
    expect(verified).toEqual([]);
  });

  it('refuses a link after 48 hours', async () => {
    const { app, verify, verified, time } = await setup();
    const token = app.verificationMails.sent[0].token;
    time.now = new Date(NOW.getTime() + 48 * 60 * 60 * 1000 + 1);
    expect((await verify.execute(token)).ok).toBe(false);
    expect(verified).toEqual([]);
  });

  it('keeps working for a link of a business that was deleted: it is just not valid', async () => {
    const { app, verify } = await setup();
    const token = app.verificationMails.sent[0].token;
    app.tenants.rows = app.tenants.rows.filter(
      (t) => t.slug !== 'barberia-sur',
    );
    expect((await verify.execute(token)).ok).toBe(false);
  });
});

describe('ResendVerificationUseCase (spec 34)', () => {
  async function withResend() {
    const base = await setup();
    const hits = new Map<string, number>();
    const resend = new ResendVerificationUseCase(
      base.tenants,
      base.app.context,
      base.app.issue,
      {
        tryConsume: (key) => {
          hits.set(key, (hits.get(key) ?? 0) + 1);
          return Promise.resolve(hits.get(key)! <= 3);
        },
        retryAfter: () => Promise.resolve(0),
      },
    );
    return { ...base, resend };
  }

  it('sends a new link that replaces the old one', async () => {
    const { app, resend, verify } = await withResend();
    const first = app.verificationMails.sent[0].token;
    await app.context.run(
      { id: 'x', slug: 'barberia-sur', isDefault: false },
      async () => {
        const result = await resend.execute({
          email: 'ana@example.com',
          adminName: 'Ana',
        });
        expect(result.ok).toBe(true);
      },
    );
    expect(app.verificationMails.sent).toHaveLength(2);
    expect(app.verifications.rows).toHaveLength(1);
    expect((await verify.execute(first)).ok).toBe(false);
    expect((await verify.execute(app.verificationMails.sent[1].token)).ok).toBe(
      true,
    );
  });

  it('says so when the email is already confirmed, and sends nothing', async () => {
    const { app, resend, verify } = await withResend();
    await verify.execute(app.verificationMails.sent[0].token);
    await app.context.run(
      { id: 'x', slug: 'barberia-sur', isDefault: false },
      async () => {
        const result = await resend.execute({
          email: 'ana@example.com',
          adminName: 'Ana',
        });
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.kind).toBe('conflict');
      },
    );
    expect(app.verificationMails.sent).toHaveLength(1);
  });

  it('stops after 3 links an hour for the same business', async () => {
    const { app, resend } = await withResend();
    await app.context.run(
      { id: 'x', slug: 'barberia-sur', isDefault: false },
      async () => {
        for (let i = 0; i < 3; i++)
          expect(
            (await resend.execute({ email: 'a@b.co', adminName: 'Ana' })).ok,
          ).toBe(true);
        const fourth = await resend.execute({
          email: 'a@b.co',
          adminName: 'Ana',
        });
        expect(fourth.ok).toBe(false);
        if (!fourth.ok)
          expect(fourth.error.message).toBe(
            'Pediste demasiados enlaces. Inténtalo de nuevo en una hora.',
          );
      },
    );
    expect(app.verificationMails.sent).toHaveLength(4); // 1 at the signup + 3 resent
  });
});
