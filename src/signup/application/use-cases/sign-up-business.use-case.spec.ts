import { SignUpCommand } from './sign-up-business.use-case';
import { PrepareBusinessUseCase } from './prepare-business.use-case';
import { ProvisionBusinessUseCase } from './provision-business.use-case';
import { SignUpBusinessUseCase } from './sign-up-business.use-case';
import { TenantService } from '../../../tenancy/application/tenant.service';
import { CreateAdminUserUseCase } from '../../../auth/application/use-cases/create-admin-user.use-case';
import { LoginAdminUseCase } from '../../../auth/application/use-cases/login-admin.use-case';
import { AdminSessionWriter } from '../../../auth/application/ports/admin-session.writer';
import { buildSignup as build, clock, NOW } from '../../signup.testing';

const command = (over: Partial<SignUpCommand> = {}): SignUpCommand => ({
  businessName: 'Barbería Sur',
  adminName: 'Ana',
  email: 'ana@example.com',
  password: 'a-long-password',
  ...over,
});

describe('SignUpBusinessUseCase', () => {
  it('creates the business with its trial, its seed, its owner and a session', async () => {
    const app = build();

    const result = await app.useCase.execute(command({ userAgent: 'jest' }));

    if (!result.ok) throw new Error(result.error.message);
    const created = app.tenants.rows.find((t) => t.slug === 'barberia-sur')!;
    expect(created).toMatchObject({
      name: 'Barbería Sur',
      status: 'active',
      isDefault: false,
      createdAt: NOW,
      trialEndsAt: new Date('2026-12-16T10:00:00Z'),
      bookingQuota: null,
    });
    expect(result.value.tenant).toEqual({
      slug: 'barberia-sur',
      name: 'Barbería Sur',
    });
    expect(result.value.user).toMatchObject({
      email: 'ana@example.com',
      name: 'Ana',
      role: 'owner',
      active: true,
    });
    expect(result.value.token).toHaveLength(43);
    expect(result.value.expiresAt.getTime()).toBeGreaterThan(NOW.getTime());
    expect(JSON.stringify(result.value)).not.toContain('h:a-long-password');
    expect(app.erased).toEqual([]);
  });

  it('creates the business in the country the owner chose (spec 60)', async () => {
    const app = build();
    app.countries.current = ['UY', 'AR'];
    const result = await app.useCase.execute(command({ country: 'AR' }));
    expect(result.ok).toBe(true);
    expect(app.tenants.rows.at(-1)).toMatchObject({
      slug: 'barberia-sur',
      country: 'AR',
    });
  });

  it.each([
    ['a country that is not enabled', ['UY'], 'AR'],
    ['no country when there are several', ['UY', 'AR'], undefined],
  ] as const)(
    'refuses %s without claiming the mailbox (spec 60)',
    async (_name, enabled, country) => {
      const app = build();
      app.countries.current = [...enabled];
      const result = await app.useCase.execute(command({ country }));
      expect(result.ok).toBe(false);
      expect(app.trialEmails.claimed.size).toBe(0);
      expect(app.tenants.rows).toHaveLength(1);
    },
  );

  it('seeds, creates the owner, opens the session and welcomes inside the new business', async () => {
    const app = build();

    const result = await app.useCase.execute(command());

    if (!result.ok) throw new Error(result.error.message);
    const id = app.tenants.rows.find((t) => t.slug === 'barberia-sur')!.id;
    expect(app.seeded).toEqual([id]);
    expect(app.welcome.sent).toEqual([
      {
        businessId: id,
        message: {
          to: 'ana@example.com',
          adminName: 'Ana',
          businessName: 'Barbería Sur',
        },
      },
    ]);
    // The owner and its session live in the new business, not in the default one.
    const inBusiness = <T>(tenantId: string, fn: () => Promise<T>) =>
      app.context.run({ id: tenantId, slug: 'x' }, fn);
    expect(
      await inBusiness(id, () =>
        app.users.findCredentialsByEmail('ana@example.com'),
      ),
    ).not.toBeNull();
    expect(
      await inBusiness('default', () =>
        app.users.findCredentialsByEmail('ana@example.com'),
      ),
    ).toBeNull();
  });

  it('starts the trial as the plan Pro, inside the new business, until the end of the trial (spec 33)', async () => {
    const app = build();
    await app.useCase.execute(command());
    const created = app.tenants.rows.find((t) => t.slug === 'barberia-sur')!;
    expect(app.trialPlans.started).toEqual([
      { businessId: created.id, endsAt: created.trialEndsAt },
    ]);
  });

  it('deletes the business when the trial plan cannot be started', async () => {
    const app = build();
    app.trialPlans.failWith = new Error('subscriptions down');
    await expect(app.useCase.execute(command())).rejects.toThrow(
      'subscriptions down',
    );
    expect(app.erased).toHaveLength(1);
    expect(app.tenants.rows.map((t) => t.slug)).toEqual(['principal']);
  });

  it('the owner can open another session with the same password', async () => {
    const app = build();
    const result = await app.useCase.execute(command());
    expect(result.ok).toBe(true);
    const id = app.tenants.rows.find((t) => t.slug === 'barberia-sur')!.id;
    const found = await app.context.run({ id, slug: 'x' }, () =>
      app.users.findCredentialsByEmail('ana@example.com'),
    );
    expect(found?.passwordHash).toBe('h:a-long-password');
  });

  it('uses the typed slug', async () => {
    const app = build();
    const result = await app.useCase.execute(command({ slug: 'Mi-Local' }));
    expect(result.ok && result.value.tenant.slug).toBe('mi-local');
  });

  it.each([
    ['an invalid slug', { slug: 'a' }, /El slug debe tener de 3 a 40/],
    ['a reserved slug', { slug: 'admin' }, /está reservado/],
    ['a repeated slug', { slug: 'principal' }, /ya está en uso/],
    ['a bad email', { email: 'nope' }, /El correo no es válido/],
    ['a weak password', { password: 'short' }, /al menos 10 caracteres/],
    ['an empty business name', { businessName: ' ' }, /nombre del negocio/],
  ])('rejects %s and creates nothing', async (_name, over, message) => {
    const app = build();

    const result = await app.useCase.execute(command(over));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toMatch(message);
    expect(app.tenants.rows.map((t) => t.slug)).toEqual(['principal']);
    expect(app.erased).toEqual([]);
    expect(app.seeded).toEqual([]);
    expect(app.welcome.sent).toEqual([]);
  });

  describe('a failure after the business exists leaves nothing', () => {
    it('when the seed fails, it deletes the business and rethrows', async () => {
      const app = build();
      app.seeder.failWith = new Error('mongo down');

      await expect(app.useCase.execute(command())).rejects.toThrow(
        'mongo down',
      );

      expect(app.erased).toHaveLength(1);
      expect(app.tenants.rows.map((t) => t.slug)).toEqual(['principal']);
      expect(app.welcome.sent).toEqual([]);
    });

    it('when the session cannot be opened, it deletes the business', async () => {
      const app = build();
      app.sessionWriter.value = {
        create: () => Promise.reject(new Error('sessions down')),
      } as unknown as AdminSessionWriter;

      await expect(app.useCase.execute(command())).rejects.toThrow(
        'sessions down',
      );

      expect(app.erased).toHaveLength(1);
      expect(app.tenants.rows.map((t) => t.slug)).toEqual(['principal']);
      expect(app.welcome.sent).toEqual([]);
    });

    it('when the owner cannot be created (a business failure), it deletes the business and answers that failure', async () => {
      const app = build();
      jest.spyOn(app.users, 'create').mockResolvedValue(null); // "email taken"

      const result = await app.useCase.execute(command());

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.message).toBe(
          'Ya existe un usuario con ese correo.',
        );
      }
      expect(app.erased).toHaveLength(1);
      expect(app.tenants.rows.map((t) => t.slug)).toEqual(['principal']);
    });

    it('the undone signup can be repeated with the same slug', async () => {
      const app = build();
      app.seeder.failWith = new Error('seed failed');
      await expect(app.useCase.execute(command())).rejects.toThrow(
        'seed failed',
      );

      app.seeder.failWith = undefined;
      const again = await app.useCase.execute(command());

      expect(again.ok).toBe(true);
    });

    it('a cleanup that fails does not hide the original failure', async () => {
      const app = build();
      app.seeder.failWith = new Error('seed failed');
      const failing = new SignUpBusinessUseCase(
        new TenantService(app.tenants, app.tenants, clock),
        new ProvisionBusinessUseCase(
          new PrepareBusinessUseCase(app.seeder, {
            execute: jest.fn(),
          } as unknown as CreateAdminUserUseCase),
          { execute: jest.fn() } as unknown as LoginAdminUseCase,
          app.welcome,
        ),
        app.context,
        { erase: () => Promise.reject(new Error('cleanup failed')) },
        clock,
        app.trialPlans,
        app.policy,
        app.trialEmails,
        app.issue,
        app.checkouts,
        app.countries,
      );

      await expect(failing.execute(command())).rejects.toThrow('seed failed');
    });
  });
});

describe('SignUpBusinessUseCase and the one trial per mailbox (spec 34)', () => {
  it('creates the business waiting for the confirmation, claims the mailbox and sends the link inside the new business', async () => {
    const app = build();
    const result = await app.useCase.execute(
      command({ email: 'Ana.Perez+x@gmail.com' }),
    );
    if (!result.ok) throw new Error(result.error.message);

    const created = app.tenants.rows.find((t) => t.slug === 'barberia-sur')!;
    expect(created.emailVerifiedAt).toBeNull();
    expect(app.trialEmails.claimed.get('anaperez@gmail.com')).toBe(
      'barberia-sur',
    );
    expect(app.verificationMails.sent).toHaveLength(1);
    expect(app.verificationMails.sent[0]).toMatchObject({
      to: 'Ana.Perez+x@gmail.com'.toLowerCase(),
      adminName: 'Ana',
      businessName: 'Barbería Sur',
    });
    // Only the hash of the token is kept.
    expect(app.verifications.rows).toHaveLength(1);
    expect(app.verifications.rows[0].tokenHash).not.toBe(
      app.verificationMails.sent[0].token,
    );
    expect(app.verifications.rows[0].expiresAt.getTime()).toBe(
      NOW.getTime() + 48 * 60 * 60 * 1000,
    );
  });

  it('refuses a second business with the same mailbox, spelled another way, and creates nothing', async () => {
    const app = build();
    await app.useCase.execute(command({ email: 'ana.perez@gmail.com' }));
    const rowsBefore = app.tenants.rows.length;

    const second = await app.useCase.execute(
      command({
        businessName: 'Otra',
        slug: 'otra',
        email: 'AnaPerez+promo@googlemail.com',
      }),
    );

    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.error.kind).toBe('conflict');
      expect(second.error.message).toBe(
        'Ese correo ya usó la prueba gratis. Entra a tu negocio o elige un plan.',
      );
    }
    expect(app.tenants.rows).toHaveLength(rowsBefore);
    expect(app.verificationMails.sent).toHaveLength(1);
  });

  it('keeps the mailbox taken after the business is deleted', async () => {
    const app = build();
    await app.useCase.execute(command({ email: 'ana@empresa.com' }));
    const created = app.tenants.rows.find((t) => t.slug === 'barberia-sur')!;
    await app.erased.push(created.id);
    app.tenants.rows = app.tenants.rows.filter((t) => t.id !== created.id);

    const again = await app.useCase.execute(
      command({ email: 'ana@empresa.com' }),
    );
    expect(again.ok).toBe(false);
  });

  it('refuses a throwaway mailbox before taking anything', async () => {
    const app = build();
    const result = await app.useCase.execute(
      command({ email: 'x@mailinator.com' }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.error.message).toBe(
        'Usa un correo que sea tuyo: ese servicio no se acepta.',
      );
    expect(app.trialEmails.claimed.size).toBe(0);
    expect(app.tenants.rows.map((t) => t.slug)).toEqual(['principal']);
  });

  it('gives the mailbox back when the signup fails, so the person can try again', async () => {
    const app = build();
    app.seeder.failWith = new Error('mongo down');
    await expect(app.useCase.execute(command())).rejects.toThrow('mongo down');
    expect(app.trialEmails.claimed.size).toBe(0);

    app.seeder.failWith = undefined;
    expect((await app.useCase.execute(command())).ok).toBe(true);
  });

  it('gives the mailbox back when the business cannot be created (address taken)', async () => {
    const app = build();
    await app.useCase.execute(command({ email: 'a@empresa.com' }));
    const taken = await app.useCase.execute(
      command({ email: 'b@empresa.com' }),
    );
    expect(taken.ok).toBe(false);
    expect(app.trialEmails.claimed.has('b@empresa.com')).toBe(false);
  });

  it('with the rule off (development and tests): no claim, no mail, and the business opens at once', async () => {
    const app = build();
    app.policy.current = 'off';
    const first = await app.useCase.execute(
      command({ email: 'ana@empresa.com' }),
    );
    const second = await app.useCase.execute(
      command({ businessName: 'Otra', slug: 'otra', email: 'ana@empresa.com' }),
    );
    expect(first.ok && second.ok).toBe(true);
    expect(app.trialEmails.claimed.size).toBe(0);
    expect(app.verificationMails.sent).toEqual([]);
    expect(
      app.tenants.rows.find((t) => t.slug === 'barberia-sur')!.emailVerifiedAt,
    ).toBeUndefined();
  });
});

describe('SignUpBusinessUseCase and the trial with a card (spec 35)', () => {
  const card = () => {
    const app = build();
    app.policy.current = 'card';
    return app;
  };

  it('creates the business closed until the gateway authorizes, with no dates of trial, and answers the payment page of the plan chosen', async () => {
    const app = card();
    const result = await app.useCase.execute(command({ planId: 'negocio' }));
    if (!result.ok) throw new Error(result.error.message);

    const created = app.tenants.rows.find((t) => t.slug === 'barberia-sur')!;
    expect(created.requiresCard).toBe(true);
    expect(created.trialEndsAt).toBeNull();
    expect(created.bookingQuota).toBeNull();
    expect(created.emailVerifiedAt).toBeUndefined();
    expect(result.value.checkoutUrl).toBe('https://pay.example/checkout/1');
    expect(app.checkouts.asked).toEqual([
      { planId: 'negocio', email: 'ana@example.com', businessId: created.id },
    ]);
  });

  it('starts no subscription of its own, and sends no link to confirm the email', async () => {
    const app = card();
    await app.useCase.execute(command());
    expect(app.trialPlans.started).toEqual([]);
    expect(app.verificationMails.sent).toEqual([]);
    expect(app.verifications.rows).toEqual([]);
  });

  it.each([[undefined], ['enterprise'], ['gratis'], [7]])(
    'chooses the plan Pro when the plan sent is %s',
    async (planId) => {
      const app = card();
      await app.useCase.execute(command({ planId }));
      expect(app.checkouts.asked[0].planId).toBe('pro');
    },
  );

  it('still creates the business, with no payment page, when the gateway cannot give one', async () => {
    const app = card();
    app.checkouts.url = null;
    const result = await app.useCase.execute(command());
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.checkoutUrl).toBeUndefined();
    expect(app.tenants.rows.map((t) => t.slug)).toContain('barberia-sur');
  });

  it('keeps one business per mailbox, and refuses a throwaway one', async () => {
    const app = card();
    await app.useCase.execute(command({ email: 'ana.perez@gmail.com' }));
    const again = await app.useCase.execute(
      command({
        businessName: 'Otra',
        slug: 'otra',
        email: 'AnaPerez+x@gmail.com',
      }),
    );
    expect(again.ok).toBe(false);
    const throwaway = await app.useCase.execute(
      command({
        businessName: 'Tres',
        slug: 'tres',
        email: 'x@mailinator.com',
      }),
    );
    expect(throwaway.ok).toBe(false);
  });

  it('in the mode with no card (email) nothing of this happens', async () => {
    const app = build();
    const result = await app.useCase.execute(command());
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.checkoutUrl).toBeUndefined();
    expect(app.checkouts.asked).toEqual([]);
    expect(
      app.tenants.rows.find((t) => t.slug === 'barberia-sur')!.requiresCard,
    ).toBeUndefined();
  });
});
