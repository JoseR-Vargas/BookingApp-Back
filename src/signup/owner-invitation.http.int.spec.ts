// The owner of the system adds a business and invites its admin (spec 51), and the public signup with no
// card by default, against the real application and the integration database.
process.env.MONGO_URI = 'mongodb://localhost:27018/booking_invitation_int_test';
process.env.PLATFORM_API_KEY = 'invitation-int-key';
process.env.SIGNUP_RATE_LIMIT_MAX = '1000';
process.env.PUBLIC_RATE_LIMIT_PER_MINUTE = '1000';
process.env.ADMIN_LOGIN_IP_LIMIT_MAX = '1000';

import { NestExpressApplication } from '@nestjs/platform-express';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Connection, Types } from 'mongoose';
import * as request from 'supertest';
import { AppModule } from '../app.module';
import { configureApp } from '../main';
import {
  EMAIL_SENDER,
  EmailMessage,
} from '../email/application/ports/email-sender.port';
import { TENANT_ACCESS_GATE } from '../tenancy/application/ports/tenant-access-gate.port';
import { TenantService } from '../tenancy/application/tenant.service';

const OWNER = { 'x-platform-key': 'invitation-int-key' };
const DAY = 86_400_000;
const INVALID_LINK =
  'El enlace no es válido o ya venció. Pide uno nuevo al administrador de BookingApp.';
const PASSWORD = 'my-new-password';
const INVITATION_SUBJECT =
  'Te invitaron a administrar tu negocio en BookingApp';

/** Every mail the application tried to send. */
const mails: EmailMessage[] = [];

describe('The owner adds a business and invites its admin (integration, spec 51)', () => {
  let app: NestExpressApplication;
  let connection: Connection;
  const http = () => request(app.getHttpServer());
  const tenants = () => connection.collection('tenants');
  const forget = () =>
    app
      .get<{ remembered: Map<string, unknown> }>(TENANT_ACCESS_GATE)
      .remembered.clear();

  const addBusiness = (body: Record<string, unknown>) =>
    http()
      .post('/api/platform/tenants')
      .set(OWNER)
      .send({ country: 'UY', ...body });
  const invitationsTo = (slug: string) =>
    mails.filter(
      (mail) =>
        mail.subject === INVITATION_SUBJECT &&
        mail.html.includes(`/n/${slug}/activar?token=`),
    );
  /** The token of the last invitation of the business, read from the link of the email. */
  const tokenOf = (slug: string): string => {
    const sent = invitationsTo(slug);
    const html = sent[sent.length - 1].html;
    const match = new RegExp(`/n/${slug}/activar\\?token=([^"&]+)`).exec(html);
    return decodeURIComponent(match![1]);
  };
  const accept = (slug: string, token: string, password = PASSWORD) =>
    http()
      .post('/api/admin/invitation/accept')
      .set('X-Tenant', slug)
      .send({ token, password });
  const login = (slug: string, email: string, password: string) =>
    http()
      .post('/api/admin/session')
      .set('X-Tenant', slug)
      .send({ email, password });
  const cookieOf = (res: request.Response) =>
    (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  const idOf = async (slug: string) =>
    String((await tenants().findOne({ slug }))!._id);

  beforeAll(async () => {
    process.env.SIGNUP_TRIAL = 'email';
    process.env.PUBLIC_APP_URL = 'https://www.bookingapp.test';
    process.env.GMAIL_USER = 'int-user';
    process.env.GMAIL_APP_PASSWORD = 'int-password';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EMAIL_SENDER)
      .useValue({
        send: (message: EmailMessage) => {
          mails.push(message);
          return Promise.resolve();
        },
      })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      rawBody: true,
    });
    configureApp(app);
    await app.init();
    connection = app.get<Connection>(getConnectionToken());
    await connection.dropDatabase();
    await Promise.all(
      Object.values(connection.models).map((model) => model.createIndexes()),
    );
    await app.get(TenantService).create({ slug: 'sur-viejo', name: 'Viejo' });
    await tenants().updateOne(
      { slug: 'sur-viejo' },
      { $set: { isDefault: true } },
    );
  }, 60000);

  afterAll(async () => {
    process.env.SIGNUP_TRIAL = 'off';
    process.env.GMAIL_USER = '';
    process.env.GMAIL_APP_PASSWORD = '';
    await connection.dropDatabase();
    await app.close();
  });

  describe('POST /api/platform/tenants', () => {
    it('answers 401 without the session of the owner nor the platform key, and creates nothing', async () => {
      const before = await tenants().countDocuments();
      const res = await http().post('/api/platform/tenants').send({
        businessName: 'Sin Clave',
        adminName: 'Ana',
        email: 'sinclave@empresa.com',
      });
      expect(res.status).toBe(401);
      expect(await tenants().countDocuments()).toBe(before);
    });

    it('creates the business with its base and the trial Pro waiting, and emails the link /n/<slug>/activar?token=…', async () => {
      const res = await addBusiness({
        businessName: 'Barbería Uno',
        adminName: 'Ana',
        email: 'Ana.Uno+x@gmail.com',
        slug: 'uno',
        password: 'ignored-password',
        planId: 'negocio',
      });

      expect(res.status).toBe(201);
      const id = await idOf('uno');
      const body = res.body as {
        business: { id: string; slug: string; name: string };
        invitation: { pending: boolean; expiresAt: string };
        invitationSent: boolean;
      };
      expect(body.business).toMatchObject({
        id,
        slug: 'uno',
        name: 'Barbería Uno',
        status: 'active',
      });
      expect(body.invitation.pending).toBe(true);
      const days = (Date.parse(body.invitation.expiresAt) - Date.now()) / DAY;
      expect(days).toBeGreaterThan(6.9);
      expect(days).toBeLessThan(7.1);
      expect(body.invitationSent).toBe(true);

      const record = await tenants().findOne({ slug: 'uno' });
      expect(record!.emailVerifiedAt).toBeNull();
      expect(record!.requiresCard).toBeUndefined();
      // The data of example of the signup: the location "Principal".
      expect(
        await connection
          .collection('locations')
          .countDocuments({ tenantId: new Types.ObjectId(id) }),
      ).toBe(1);
      expect(
        await connection
          .collection('subscriptions')
          .findOne({ tenantId: new Types.ObjectId(id) }),
      ).toMatchObject({ planId: 'pro', status: 'trialing' });
      expect(
        await connection
          .collection('trial_emails')
          .findOne({ canonicalEmail: 'anauno@gmail.com' }),
      ).toMatchObject({ firstTenantSlug: 'uno' });

      const sent = invitationsTo('uno');
      expect(sent).toHaveLength(1);
      expect(sent[0].to).toBe('ana.uno+x@gmail.com');
      expect(sent[0].html).toContain(
        'https://www.bookingapp.test/n/uno/activar?token=',
      );
      const stored = await connection
        .collection('admin_invitations')
        .find({ tenantId: new Types.ObjectId(id) })
        .toArray();
      expect(stored).toHaveLength(1);
      expect(stored[0].tokenHash).not.toBe(tokenOf('uno'));
      expect(stored[0]).toMatchObject({ usedAt: null, revokedAt: null });
    });

    it('keeps the business closed to the public and the admin out with any password before the invitation is accepted', async () => {
      forget();
      for (const path of ['/api/catalog', '/api/branding']) {
        const res = await http().get(path).set('X-Tenant', 'uno');
        expect(res.status).toBe(404);
      }
      for (const password of [PASSWORD, tokenOf('uno'), 'ignored-password']) {
        const res = await login('uno', 'ana.uno+x@gmail.com', password);
        expect(res.status).toBe(401);
      }
    });

    it('shows the invitation pending in the detail of the business', async () => {
      const res = await http()
        .get(`/api/platform/tenants/${await idOf('uno')}`)
        .set(OWNER)
        .expect(200);
      const invitation = (
        res.body as { invitation: { pending: boolean; expiresAt: string } }
      ).invitation;
      expect(invitation.pending).toBe(true);
      expect(typeof invitation.expiresAt).toBe('string');
    });

    it('answers 409 with the message of the spec 34 for a mailbox that already took the trial, and creates nothing', async () => {
      const before = await tenants().countDocuments();
      const res = await addBusiness({
        businessName: 'Otra',
        adminName: 'Ana',
        email: 'anauno@googlemail.com',
        slug: 'otra',
      });
      expect(res.status).toBe(409);
      expect((res.body as { message: string }).message).toBe(
        'Ese correo ya usó la prueba gratis. Entra a tu negocio o elige un plan.',
      );
      expect(await tenants().countDocuments()).toBe(before);
      expect(await tenants().findOne({ slug: 'otra' })).toBeNull();
    });

    it('answers the rejection of the spec 34 for a disposable mailbox and the error of the signup for a slug taken', async () => {
      const disposable = await addBusiness({
        businessName: 'Tirar',
        adminName: 'Ana',
        email: 'a@mailinator.com',
      });
      expect(disposable.status).toBe(400);
      expect((disposable.body as { message: string }).message).toBe(
        'Usa un correo que sea tuyo: ese servicio no se acepta.',
      );
      const taken = await addBusiness({
        businessName: 'Repetido',
        adminName: 'Ana',
        email: 'repetido@empresa.com',
        slug: 'uno',
      });
      expect(taken.status).toBe(409);
      // The mailbox goes back: the business was never created.
      expect(
        await connection
          .collection('trial_emails')
          .findOne({ canonicalEmail: 'repetido@empresa.com' }),
      ).toBeNull();
    });
  });

  describe('POST /api/admin/invitation/accept', () => {
    it('answers 400 with the message of the spec for an unknown token and for the token of another business', async () => {
      for (const [slug, token] of [
        ['uno', 'invented'],
        ['sur-viejo', tokenOf('uno')],
      ]) {
        const res = await accept(slug, token);
        expect(res.status).toBe(400);
        expect((res.body as { message: string }).message).toBe(INVALID_LINK);
      }
    });

    it('sets the password, opens the business and starts the 21 days of the trial Pro from the acceptance', async () => {
      const token = tokenOf('uno');
      const res = await accept('uno', token);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        message: 'Listo. Ya puedes entrar a tu negocio.',
      });

      const record = await tenants().findOne({ slug: 'uno' });
      expect(record!.emailVerifiedAt).toBeInstanceOf(Date);
      const days = ((record!.trialEndsAt as Date).getTime() - Date.now()) / DAY;
      expect(days).toBeGreaterThan(20.9);
      expect(days).toBeLessThan(21.1);
      const subscription = await connection
        .collection('subscriptions')
        .findOne({ tenantId: record!._id as Types.ObjectId });
      expect(subscription).toMatchObject({
        planId: 'pro',
        status: 'trialing',
      });
      expect(subscription!.currentPeriodEnd).toEqual(record!.trialEndsAt);

      const entered = await login('uno', 'ana.uno+x@gmail.com', PASSWORD);
      expect(entered.status).toBe(200);
      const session = await http()
        .get('/api/admin/session')
        .set({ 'X-Tenant': 'uno', Cookie: cookieOf(entered) })
        .expect(200);
      expect(session.body).toMatchObject({
        emailVerified: true,
        plan: { planId: 'pro', status: 'trialing' },
      });
      forget();
      await http().get('/api/catalog').set('X-Tenant', 'uno').expect(200);

      const detail = await http()
        .get(`/api/platform/tenants/${await idOf('uno')}`)
        .set(OWNER)
        .expect(200);
      expect((detail.body as { invitation: unknown }).invitation).toEqual({
        pending: false,
        expiresAt: null,
      });
    });

    it('is single use', async () => {
      const res = await accept('uno', tokenOf('uno'), 'another-password');
      expect(res.status).toBe(400);
      expect((res.body as { message: string }).message).toBe(INVALID_LINK);
      await login('uno', 'ana.uno+x@gmail.com', 'another-password').expect(401);
    });

    it('answers 400 Datos inválidos for a password shorter than 10 characters', async () => {
      const res = await accept('uno', 'whatever', 'short');
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        statusCode: 400,
        message: 'Datos inválidos.',
        fields: ['password'],
      });
    });
  });

  describe('POST /api/platform/tenants/:id/invitation', () => {
    beforeAll(async () => {
      const res = await addBusiness({
        businessName: 'Negocio Dos',
        adminName: 'Beto',
        email: 'beto@empresa.com',
        slug: 'dos',
      });
      expect(res.status).toBe(201);
    });

    it('answers 401 without the session of the owner nor the platform key', async () => {
      await http()
        .post(`/api/platform/tenants/${await idOf('dos')}/invitation`)
        .expect(401);
    });

    it('sends a new link and the earlier one answers 400', async () => {
      const first = tokenOf('dos');
      const res = await http()
        .post(`/api/platform/tenants/${await idOf('dos')}/invitation`)
        .set(OWNER);
      expect(res.status).toBe(200);
      const body = res.body as {
        invitation: { pending: boolean; expiresAt: string };
        invitationSent: boolean;
      };
      expect(body.invitation.pending).toBe(true);
      expect(body.invitationSent).toBe(true);
      expect(invitationsTo('dos')).toHaveLength(2);
      const second = tokenOf('dos');
      expect(second).not.toBe(first);

      const old = await accept('dos', first);
      expect(old.status).toBe(400);
      expect((old.body as { message: string }).message).toBe(INVALID_LINK);
    });

    it('refuses a link older than 7 days', async () => {
      await connection
        .collection('admin_invitations')
        .updateMany(
          { tenantId: new Types.ObjectId(await idOf('dos')) },
          { $set: { expiresAt: new Date(Date.now() - 1000) } },
        );
      const res = await accept('dos', tokenOf('dos'));
      expect(res.status).toBe(400);
      expect((res.body as { message: string }).message).toBe(INVALID_LINK);
      expect(
        (await tenants().findOne({ slug: 'dos' }))!.emailVerifiedAt,
      ).toBeNull();
    });

    it('answers 409 once the invitation was accepted, and 404 for a business that does not exist', async () => {
      const accepted = await http()
        .post(`/api/platform/tenants/${await idOf('uno')}/invitation`)
        .set(OWNER);
      expect(accepted.status).toBe(409);
      expect((accepted.body as { message: string }).message).toBe(
        'La invitación ya fue aceptada.',
      );
      const missing = await http()
        .post(
          `/api/platform/tenants/${new Types.ObjectId().toHexString()}/invitation`,
        )
        .set(OWNER);
      expect(missing.status).toBe(404);
    });
  });

  it('on day 22 without payment a business created by the owner is 404 to the public and 200 in /api/admin/session (spec 32)', async () => {
    const id = new Types.ObjectId(await idOf('uno'));
    const past = new Date(Date.now() - DAY);
    await tenants().updateOne({ _id: id }, { $set: { trialEndsAt: past } });
    await connection
      .collection('subscriptions')
      .updateOne({ tenantId: id }, { $set: { currentPeriodEnd: past } });
    forget();
    const entered = await login('uno', 'ana.uno+x@gmail.com', PASSWORD);
    expect(entered.status).toBe(200);
    await http().get('/api/catalog').set('X-Tenant', 'uno').expect(404);
    await http()
      .get('/api/admin/session')
      .set({ 'X-Tenant': 'uno', Cookie: cookieOf(entered) })
      .expect(200);
  });

  describe('the public signup (spec 51)', () => {
    it('without SIGNUP_TRIAL is the trial with no card: 201 without checkoutUrl, no requiresCard, and the email of confirmation of the spec 34', async () => {
      const saved = {
        trial: process.env.SIGNUP_TRIAL,
        legacy: process.env.EMAIL_VERIFICATION,
      };
      delete process.env.SIGNUP_TRIAL;
      delete process.env.EMAIL_VERIFICATION;
      try {
        const res = await http().post('/api/signup').send({
          businessName: 'Publico',
          adminName: 'Carla',
          email: 'carla@empresa.com',
          password: 'a-long-password',
          slug: 'publico',
          planId: 'negocio',
        });
        expect(res.status).toBe(201);
        expect(res.body).not.toHaveProperty('checkoutUrl');
        const record = await tenants().findOne({ slug: 'publico' });
        expect(record!.requiresCard).toBeUndefined();
        expect(record!.emailVerifiedAt).toBeNull();
        expect(
          mails.filter(
            (mail) =>
              mail.to === 'carla@empresa.com' &&
              mail.subject === 'Confirma tu correo para abrir tu negocio',
          ),
        ).toHaveLength(1);
      } finally {
        process.env.SIGNUP_TRIAL = saved.trial;
        if (saved.legacy === undefined) delete process.env.EMAIL_VERIFICATION;
        else process.env.EMAIL_VERIFICATION = saved.legacy;
      }
    });
  });

  describe('regression probes of the independent verification (spec 51)', () => {
    const RESET_SUBJECT = 'Cambiá tu contraseña de BookingApp';
    const resetMailsTo = (to: string) =>
      mails.filter((mail) => mail.to === to && mail.subject === RESET_SUBJECT);
    /** The mail of a reset leaves in the background: give it a moment. */
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    const resetTokenOf = (to: string): string => {
      const sent = resetMailsTo(to);
      const match = /restablecer\?token=([^"&]+)/.exec(
        sent[sent.length - 1].html,
      );
      return decodeURIComponent(match![1]);
    };
    const invite = async (slug: string, email: string) => {
      const res = await addBusiness({
        businessName: `Negocio ${slug}`,
        adminName: 'Ana',
        email,
        slug,
      });
      expect(res.status).toBe(201);
    };

    it('1: before the acceptance "forgot" answers 202 and sends nothing, a reset never works and the login is 401; after it both work', async () => {
      await invite('olvido', 'olvido@empresa.com');
      const forgot = () =>
        http()
          .post('/api/admin/password/forgot')
          .set('X-Tenant', 'olvido')
          .send({ email: 'olvido@empresa.com' });

      const asked = await forgot();
      expect(asked.status).toBe(202);
      await settle();
      expect(resetMailsTo('olvido@empresa.com')).toEqual([]);
      expect(
        await connection.collection('admin_password_resets').countDocuments({
          tenantId: new Types.ObjectId(await idOf('olvido')),
        }),
      ).toBe(0);
      const reset = await http()
        .post('/api/admin/password/reset')
        .set('X-Tenant', 'olvido')
        .send({ token: 'any-token', password: 'hijacked-password' });
      expect(reset.status).not.toBe(200);
      await login('olvido', 'olvido@empresa.com', 'hijacked-password').expect(
        401,
      );

      await accept('olvido', tokenOf('olvido')).expect(200);
      await forgot().expect(202);
      await settle();
      expect(resetMailsTo('olvido@empresa.com')).toHaveLength(1);
      await http()
        .post('/api/admin/password/reset')
        .set('X-Tenant', 'olvido')
        .send({
          token: resetTokenOf('olvido@empresa.com'),
          password: 'reset-password',
        })
        .expect(200);
      await login('olvido', 'olvido@empresa.com', 'reset-password').expect(200);
    });

    it('2: of five parallel accepts with the same token only one wins', async () => {
      await invite('carrera', 'carrera@empresa.com');
      const token = tokenOf('carrera');
      const results = await Promise.all(
        Array.from({ length: 5 }, () => accept('carrera', token)),
      );
      expect(results.map((res) => res.status).sort()).toEqual([
        200, 400, 400, 400, 400,
      ]);
    });

    it('3: an accept without X-Tenant answers 400 with the message of the spec, and the token still works with it', async () => {
      await invite('sin-header', 'sinheader@empresa.com');
      const token = tokenOf('sin-header');
      const res = await http()
        .post('/api/admin/invitation/accept')
        .send({ token, password: PASSWORD });
      expect(res.status).toBe(400);
      expect((res.body as { message: string }).message).toBe(INVALID_LINK);
      await accept('sin-header', token).expect(200);
    });

    it('4: an empty password never logs in before the acceptance, and the resend after it is 409', async () => {
      await invite('vacio', 'vacio@empresa.com');
      await login('vacio', 'vacio@empresa.com', '').expect(401);
      await accept('vacio', tokenOf('vacio')).expect(200);
      const resend = await http()
        .post(`/api/platform/tenants/${await idOf('vacio')}/invitation`)
        .set(OWNER);
      expect(resend.status).toBe(409);
    });

    it('5: a refused creation leaves tenants, trial_emails, admin_invitations and admin_users unchanged', async () => {
      const snapshot = async () => {
        const counts: Record<string, number> = {};
        for (const name of [
          'tenants',
          'trial_emails',
          'admin_invitations',
          'admin_users',
        ]) {
          counts[name] = await connection.collection(name).countDocuments();
        }
        return counts;
      };
      const before = await snapshot();
      const used = await addBusiness({
        businessName: 'Usado',
        adminName: 'Ana',
        email: 'olvido@empresa.com',
      });
      expect(used.status).toBe(409);
      const taken = await addBusiness({
        businessName: 'Tomado',
        adminName: 'Ana',
        email: 'tomado@empresa.com',
        slug: 'olvido',
      });
      expect(taken.status).toBe(409);
      const empty = await addBusiness({
        businessName: '',
        adminName: 'Ana',
        email: 'vacio2@empresa.com',
      });
      expect(empty.status).toBe(400);
      expect(await snapshot()).toEqual(before);
    });

    it('erases the invitations of a deleted business', async () => {
      await invite('borrado', 'borrado@empresa.com');
      const id = await idOf('borrado');
      expect(
        await connection
          .collection('admin_invitations')
          .countDocuments({ tenantId: new Types.ObjectId(id) }),
      ).toBe(1);
      await http()
        .delete(`/api/platform/tenants/${id}`)
        .set(OWNER)
        .send({ confirm: 'borrado' })
        .expect(200);
      expect(
        await connection
          .collection('admin_invitations')
          .countDocuments({ tenantId: new Types.ObjectId(id) }),
      ).toBe(0);
    });
  });
});
