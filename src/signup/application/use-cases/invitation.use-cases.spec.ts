import { DomainError } from '../../../shared/domain/domain-error';
import { Result } from '../../../shared/domain/result';
import { NOW, buildInvitations } from '../../signup.testing';

const DAY = 24 * 60 * 60 * 1000;
const INVALID_LINK =
  'El enlace no es válido o ya venció. Pide uno nuevo al administrador de BookingApp.';
const NEW_PASSWORD = 'my-new-password';

const draft = (over: Record<string, unknown> = {}) => ({
  businessName: 'Barbería Sur',
  adminName: 'Ana',
  email: 'Ana.Perez@gmail.com',
  country: 'UY',
  ...over,
});

const failure = <T>(result: Result<T, DomainError>): DomainError => {
  if (result.ok) throw new Error('expected an Err');
  return result.error;
};

async function invited(over: Record<string, unknown> = {}) {
  const app = buildInvitations();
  const result = await app.invite.execute(draft(over));
  if (!result.ok) throw new Error(result.error.message);
  return {
    app,
    outcome: result.value,
    token: app.invitationMails.messages[0]?.token,
  };
}

describe('InviteBusinessUseCase (spec 51)', () => {
  it('creates a business of any country, whatever the public signup accepts (spec 60)', async () => {
    const { app } = await invited({ country: 'AR' });
    expect(app.countries.current).toEqual(['UY']);
    expect(app.tenants.rows.at(-1)!.country).toBe('AR');
  });

  it.each([
    [undefined, 'Elige el país del negocio.'],
    ['BR', 'El país no está disponible.'],
  ])(
    'refuses the country %p without claiming the mailbox (spec 60)',
    async (country, message) => {
      const app = buildInvitations();
      const error = failure(await app.invite.execute(draft({ country })));
      expect(error.kind).toBe('validation');
      expect(error.message).toBe(message);
      expect(app.trialEmails.claimed.size).toBe(0);
      expect(app.tenants.rows).toHaveLength(1);
    },
  );

  it('creates the business closed until the invitation is accepted, with its base, its owner, the trial Pro and the mailbox claimed', async () => {
    const { app, outcome } = await invited();

    const tenant = app.tenants.rows.find((t) => t.slug === 'barberia-sur')!;
    expect(outcome).toEqual({
      tenant: { id: tenant.id, slug: 'barberia-sur', name: 'Barbería Sur' },
      invitation: { expiresAt: new Date(NOW.getTime() + 7 * DAY) },
      invitationSent: true,
    });
    expect(tenant.emailVerifiedAt).toBeNull();
    expect(tenant.requiresCard).toBeUndefined();
    expect(tenant.trialEndsAt).toEqual(new Date(NOW.getTime() + 21 * DAY));
    expect(app.seeded).toEqual([tenant.id]);
    expect(app.trialPlans.started).toEqual([
      { businessId: tenant.id, endsAt: new Date(NOW.getTime() + 21 * DAY) },
    ]);
    expect(app.trialEmails.claimed.get('anaperez@gmail.com')).toBe(
      'barberia-sur',
    );
    // No session, no welcome and no link of confirmation: the invitation is the only mail.
    expect(app.welcome.sent).toEqual([]);
    expect(app.verificationMails.sent).toEqual([]);
    const users = await app.inBusiness('barberia-sur', () => app.users.list());
    expect(users).toEqual([
      expect.objectContaining({
        email: 'ana.perez@gmail.com',
        name: 'Ana',
        role: 'owner',
        // Inactive until it accepts: no login and no link to change the password.
        active: false,
      }),
    ]);
  });

  it('emails the link of the business and keeps only the hash of its token, valid 7 days', async () => {
    const { app, token } = await invited();

    expect(app.invitationMails.messages).toEqual([
      {
        to: 'ana.perez@gmail.com',
        adminName: 'Ana',
        businessName: 'Barbería Sur',
        tenantSlug: 'barberia-sur',
        token: expect.any(String) as string,
      },
    ]);
    const stored = await app.inBusiness('barberia-sur', () =>
      app.invitations.list(),
    );
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      usedAt: null,
      revokedAt: null,
      createdAt: NOW,
      expiresAt: new Date(NOW.getTime() + 7 * DAY),
    });
    expect(stored[0].tokenHash).not.toBe(token);
  });

  it('leaves the admin unable to log in with any password before accepting', async () => {
    const { app, token } = await invited();
    for (const password of [NEW_PASSWORD, token, '', 'a-long-password']) {
      const login = await app.inBusiness('barberia-sur', () =>
        app.login.execute({ email: 'ana.perez@gmail.com', password }),
      );
      expect(login.ok).toBe(false);
    }
  });

  it('refuses a mailbox that already took the trial with the message of the spec 34, and creates nothing', async () => {
    const app = buildInvitations();
    app.trialEmails.claimed.set('anaperez@gmail.com', 'otro');
    const before = app.tenants.rows.length;

    const error = failure(
      await app.invite.execute(draft({ email: 'ana.perez+x@googlemail.com' })),
    );

    expect(error.kind).toBe('conflict');
    expect(error.message).toBe(
      'Ese correo ya usó la prueba gratis. Entra a tu negocio o elige un plan.',
    );
    expect(app.tenants.rows).toHaveLength(before);
    expect(app.invitationMails.messages).toEqual([]);
  });

  it('refuses a disposable mailbox with the rejection of the spec 34', async () => {
    const app = buildInvitations();
    const error = failure(
      await app.invite.execute(draft({ email: 'a@mailinator.com' })),
    );
    expect(error.kind).toBe('validation');
    expect(error.message).toBe(
      'Usa un correo que sea tuyo: ese servicio no se acepta.',
    );
    expect(app.trialEmails.claimed.size).toBe(0);
  });

  it('answers the error of the signup for a slug taken and gives the mailbox back', async () => {
    const app = buildInvitations();
    const error = failure(
      await app.invite.execute(draft({ slug: 'principal' })),
    );
    expect(error.kind).toBe('conflict');
    expect(error.message).toContain('principal');
    expect(app.trialEmails.claimed.size).toBe(0);
  });

  it('checks the fields with the rules of the signup before claiming anything', async () => {
    const app = buildInvitations();
    expect(
      failure(await app.invite.execute(draft({ adminName: '' }))).message,
    ).toBe('El nombre debe tener entre 1 y 80 caracteres.');
    expect(app.trialEmails.claimed.size).toBe(0);
    expect(app.tenants.rows).toHaveLength(1);
  });

  it('keeps the business when the mail does not leave, and says so', async () => {
    const app = buildInvitations();
    app.invitationMails.sent = false;
    const result = await app.invite.execute(draft());
    expect(result.ok && result.value.invitationSent).toBe(false);
    expect(app.tenants.rows.map((t) => t.slug)).toContain('barberia-sur');
    expect(app.erased).toEqual([]);
  });

  it('erases the business and gives the mailbox back when setting it up fails', async () => {
    const app = buildInvitations();
    app.seeder.failWith = new Error('seed failed');
    await expect(app.invite.execute(draft())).rejects.toThrow('seed failed');
    expect(app.trialEmails.claimed.size).toBe(0);
    expect(app.tenants.rows.map((t) => t.slug)).not.toContain('barberia-sur');
    expect(app.erased).toHaveLength(1);
  });

  it('with the rule turned off (development and tests) does not claim the mailbox', async () => {
    const app = buildInvitations();
    app.policy.current = 'off';
    const result = await app.invite.execute(draft());
    expect(result.ok).toBe(true);
    expect(app.trialEmails.claimed.size).toBe(0);
  });

  it('is never the trial with a card, whatever the signup asks', async () => {
    const app = buildInvitations();
    app.policy.current = 'card';
    await app.invite.execute(draft());
    const tenant = app.tenants.rows.find((t) => t.slug === 'barberia-sur')!;
    expect(tenant.requiresCard).toBeUndefined();
    expect(tenant.emailVerifiedAt).toBeNull();
    expect(app.checkouts.asked).toEqual([]);
    expect(app.trialEmails.claimed.size).toBe(1);
  });
});

describe('AcceptInvitationUseCase (spec 51)', () => {
  it('sets the password, confirms the email, starts the 21 days from now and spends the link', async () => {
    const { app, token } = await invited();
    app.time.now = new Date(NOW.getTime() + 3 * DAY);

    const result = await app.inBusiness('barberia-sur', () =>
      app.accept.execute({ token, password: NEW_PASSWORD }),
    );

    expect(result).toEqual({ ok: true, value: undefined });
    const tenant = app.tenants.rows.find((t) => t.slug === 'barberia-sur')!;
    const endsAt = new Date(app.time.now.getTime() + 21 * DAY);
    expect(app.verified).toEqual([{ id: tenant.id, at: app.time.now, endsAt }]);
    expect(app.trialPlans.restarted).toEqual([
      { businessId: tenant.id, endsAt },
    ]);
    expect(app.invalidated).toEqual(['barberia-sur']);
    const login = await app.inBusiness('barberia-sur', () =>
      app.login.execute({
        email: 'ana.perez@gmail.com',
        password: NEW_PASSWORD,
      }),
    );
    expect(login.ok).toBe(true);
    const [user] = await app.inBusiness('barberia-sur', () => app.users.list());
    expect(user.active).toBe(true);
    const [stored] = await app.inBusiness('barberia-sur', () =>
      app.invitations.list(),
    );
    expect(stored.usedAt).toEqual(app.time.now);
  });

  it('is single use', async () => {
    const { app, token } = await invited();
    const accept = () =>
      app.inBusiness('barberia-sur', () =>
        app.accept.execute({ token, password: NEW_PASSWORD }),
      );
    expect((await accept()).ok).toBe(true);
    const again = failure(await accept());
    expect(again.kind).toBe('validation');
    expect(again.message).toBe(INVALID_LINK);
    expect(app.verified).toHaveLength(1);
  });

  it('refuses a link after 7 days, and changes nothing', async () => {
    const { app, token } = await invited();
    app.time.now = new Date(NOW.getTime() + 7 * DAY);
    const error = failure(
      await app.inBusiness('barberia-sur', () =>
        app.accept.execute({ token, password: NEW_PASSWORD }),
      ),
    );
    expect(error.message).toBe(INVALID_LINK);
    expect(app.verified).toEqual([]);
    const login = await app.inBusiness('barberia-sur', () =>
      app.login.execute({
        email: 'ana.perez@gmail.com',
        password: NEW_PASSWORD,
      }),
    );
    expect(login.ok).toBe(false);
  });

  it('refuses an unknown token and the token of another business', async () => {
    const { app, token } = await invited();
    const other = await app.invite.execute(
      draft({ businessName: 'Norte', email: 'norte@empresa.com' }),
    );
    expect(other.ok).toBe(true);
    for (const [slug, value] of [
      ['barberia-sur', 'nope'],
      ['norte', token],
    ]) {
      const error = failure(
        await app.inBusiness(slug, () =>
          app.accept.execute({ token: value, password: NEW_PASSWORD }),
        ),
      );
      expect(error.message).toBe(INVALID_LINK);
    }
    expect(app.verified).toEqual([]);
  });

  it('checks the password first: a short one changes nothing and the link keeps working', async () => {
    const { app, token } = await invited();
    const error = failure(
      await app.inBusiness('barberia-sur', () =>
        app.accept.execute({ token, password: 'short' }),
      ),
    );
    expect(error.message).toBe(
      'La contraseña debe tener al menos 10 caracteres.',
    );
    const ok = await app.inBusiness('barberia-sur', () =>
      app.accept.execute({ token, password: NEW_PASSWORD }),
    );
    expect(ok.ok).toBe(true);
  });
});

describe('ResendInvitationUseCase (spec 51)', () => {
  const sur = (app: ReturnType<typeof buildInvitations>) => {
    const t = app.tenants.rows.find((row) => row.slug === 'barberia-sur')!;
    return { id: t.id, slug: t.slug, name: t.name };
  };

  it('sends a new link of 7 days from now and the earlier one stops serving', async () => {
    const { app, token: first } = await invited();
    app.time.now = new Date(NOW.getTime() + 8 * DAY);

    const result = await app.resend.execute(sur(app));

    expect(result).toEqual({
      ok: true,
      value: {
        invitation: { expiresAt: new Date(app.time.now.getTime() + 7 * DAY) },
        invitationSent: true,
      },
    });
    expect(app.invitationMails.messages).toHaveLength(2);
    const second = app.invitationMails.messages[1];
    expect(second).toMatchObject({
      to: 'ana.perez@gmail.com',
      tenantSlug: 'barberia-sur',
    });
    expect(second.token).not.toBe(first);
    const old = failure(
      await app.inBusiness('barberia-sur', () =>
        app.accept.execute({ token: first, password: NEW_PASSWORD }),
      ),
    );
    expect(old.message).toBe(INVALID_LINK);
    const fresh = await app.inBusiness('barberia-sur', () =>
      app.accept.execute({ token: second.token, password: NEW_PASSWORD }),
    );
    expect(fresh.ok).toBe(true);
  });

  it('says whether the mail left', async () => {
    const { app } = await invited();
    app.invitationMails.sent = false;
    const result = await app.resend.execute(sur(app));
    expect(result.ok && result.value.invitationSent).toBe(false);
  });

  it('refuses a business whose invitation was accepted', async () => {
    const { app, token } = await invited();
    await app.inBusiness('barberia-sur', () =>
      app.accept.execute({ token, password: NEW_PASSWORD }),
    );
    const error = failure(await app.resend.execute(sur(app)));
    expect(error.kind).toBe('conflict');
    expect(error.message).toBe('La invitación ya fue aceptada.');
    expect(app.invitationMails.messages).toHaveLength(1);
  });

  it('refuses a business that was never invited', async () => {
    const app = buildInvitations();
    const error = failure(
      await app.resend.execute({ id: 'default', slug: 'principal', name: 'P' }),
    );
    expect(error.kind).toBe('conflict');
    expect(error.message).toBe(
      'Este negocio no tiene una invitación pendiente.',
    );
  });
});

describe('GetInvitationStatusUseCase (spec 51)', () => {
  it('is pending with its expiry until it is accepted', async () => {
    const { app, token } = await invited();
    const sur = app.tenants.rows.find((t) => t.slug === 'barberia-sur')!;
    await expect(app.status.execute(sur)).resolves.toEqual({
      pending: true,
      expiresAt: new Date(NOW.getTime() + 7 * DAY),
    });
    await app.inBusiness('barberia-sur', () =>
      app.accept.execute({ token, password: NEW_PASSWORD }),
    );
    await expect(app.status.execute(sur)).resolves.toEqual({
      pending: false,
      expiresAt: null,
    });
  });

  it('is not pending for a business that was never invited', async () => {
    const app = buildInvitations();
    await expect(
      app.status.execute({ id: 'default', slug: 'principal' }),
    ).resolves.toEqual({ pending: false, expiresAt: null });
  });
});
