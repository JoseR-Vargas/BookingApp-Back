// The confirmation of the email and the one trial per mailbox against the real application and the
// integration database (spec 34).
process.env.MONGO_URI = 'mongodb://localhost:27018/booking_verify_int_test';
process.env.ADMIN_API_KEY = 'verify-int-key';
process.env.ADMIN_USERNAME = '';
process.env.SIGNUP_RATE_LIMIT_MAX = '1000';

import { NestExpressApplication } from '@nestjs/platform-express';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Connection, Types } from 'mongoose';
import * as request from 'supertest';
import { AppModule } from '../app.module';
import { configureApp } from '../main';
import {
  TENANT_ERASER,
  TenantEraser,
} from '../tenancy/application/ports/tenant-eraser.port';
import { TenantService } from '../tenancy/application/tenant.service';
import {
  VERIFICATION_MAILER,
  VerificationMessage,
} from './application/ports/verification-mailer.port';

const PASSWORD = 'a-long-password';
const sent: VerificationMessage[] = [];

describe('Email confirmation and one trial per mailbox (integration)', () => {
  let app: NestExpressApplication;
  let connection: Connection;
  const http = () => request(app.getHttpServer());
  const tenants = () => connection.collection('tenants');

  async function signUp(email: string, slug: string) {
    const res = await http()
      .post('/api/signup')
      .send({
        businessName: `Negocio ${slug}`,
        adminName: 'Ana',
        email,
        password: PASSWORD,
        slug,
      });
    return res;
  }
  const cookieOf = (res: request.Response) =>
    (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  const lastToken = () => sent[sent.length - 1].token;

  beforeAll(async () => {
    process.env.EMAIL_VERIFICATION = 'on';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(VERIFICATION_MAILER)
      .useValue({
        send: (message: VerificationMessage) => {
          sent.push(message);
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
    // Dropping the database dropped the indexes the models built at startup (the unique ones are the
    // rule of this suite): build them again.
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
    process.env.EMAIL_VERIFICATION = 'off';
    await connection.dropDatabase();
    await app.close();
  });

  it('keeps the business closed to the public, and the panel open, until the email is confirmed', async () => {
    const created = await signUp('Dana.Uno+a@gmail.com', 'uno');
    expect(created.status).toBe(201);
    const cookie = cookieOf(created);

    const record = await tenants().findOne({ slug: 'uno' });
    expect(record!.emailVerifiedAt).toBeNull();
    for (const path of ['/api/catalog', '/api/branding']) {
      const res = await http().get(path).set('X-Tenant', 'uno');
      expect(res.status).toBe(404);
      expect((res.body as { message: string }).message).toBe(
        'Negocio no encontrado',
      );
    }
    const session = await http()
      .get('/api/admin/session')
      .set({ 'X-Tenant': 'uno', Cookie: cookie })
      .expect(200);
    expect(session.body).toMatchObject({
      emailVerified: false,
      plan: { planId: 'pro', status: 'trialing' },
    });
    // The mailbox is taken, in its canonical form, and only the hash of the token is stored.
    expect(
      await connection
        .collection('trial_emails')
        .findOne({ canonicalEmail: 'danauno@gmail.com' }),
    ).toMatchObject({ firstTenantSlug: 'uno' });
    const stored = await connection
      .collection('email_verifications')
      .findOne({ tenantSlug: 'uno' });
    expect(stored!.tokenHash).not.toBe(lastToken());
  });

  it('refuses a second business with the same mailbox, spelled another way, and leaves nothing behind', async () => {
    const before = await tenants().countDocuments();
    const second = await signUp('danauno@googlemail.com', 'dos');
    expect(second.status).toBe(409);
    expect((second.body as { message: string }).message).toBe(
      'Ese correo ya usó la prueba gratis. Entra a tu negocio o elige un plan.',
    );
    expect(await tenants().countDocuments()).toBe(before);
    expect(await tenants().findOne({ slug: 'dos' })).toBeNull();
  });

  it('opens the business and starts the 21 days from the confirmation, once', async () => {
    const token = lastToken();
    const res = await http()
      .get('/api/signup/verify')
      .query({ token })
      .expect(200);
    expect(res.body).toEqual({ ok: true, slug: 'uno' });

    const record = await tenants().findOne({ slug: 'uno' });
    expect(record!.emailVerifiedAt).toBeInstanceOf(Date);
    const days =
      ((record!.trialEndsAt as Date).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(20.9);
    expect(days).toBeLessThan(21.1);
    const subscription = await connection
      .collection('subscriptions')
      .findOne({ tenantId: record!._id as Types.ObjectId });
    expect(subscription!.currentPeriodEnd).toEqual(record!.trialEndsAt);
    expect(subscription!.status).toBe('trialing');

    await http().get('/api/catalog').set('X-Tenant', 'uno').expect(200);
    expect(
      await connection
        .collection('email_verifications')
        .findOne({ tenantSlug: 'uno' }),
    ).toBeNull();
    // Single use.
    await http().get('/api/signup/verify').query({ token }).expect(400);
  });

  it.each([
    ['an invented token', 'nope'],
    ['no token', undefined],
  ])('answers 400 with %s', async (_n, token) => {
    const res = await http()
      .get('/api/signup/verify')
      .query(token ? { token } : {});
    expect(res.status).toBe(400);
    expect((res.body as { message: string }).message).toBe(
      'El enlace no es válido o ya venció. Pide uno nuevo desde tu panel.',
    );
  });

  it('refuses a link after 48 hours', async () => {
    await signUp('tres@empresa.com', 'tres').then((r) =>
      expect(r.status).toBe(201),
    );
    const token = lastToken();
    await connection
      .collection('email_verifications')
      .updateOne(
        { tenantSlug: 'tres' },
        { $set: { expiresAt: new Date(Date.now() - 1000) } },
      );
    await http().get('/api/signup/verify').query({ token }).expect(400);
    expect(
      (await tenants().findOne({ slug: 'tres' }))!.emailVerifiedAt,
    ).toBeNull();
  });

  describe('sending the link again', () => {
    it('replaces the old link, answers 409 when confirmed and 429 after 3 an hour', async () => {
      const created = await signUp('cuatro@empresa.com', 'cuatro');
      const cookie = cookieOf(created);
      const as = { 'X-Tenant': 'cuatro', Cookie: cookie };
      const first = lastToken();

      await http().post('/api/admin/email/resend').set(as).expect(200);
      const second = lastToken();
      expect(second).not.toBe(first);
      await http()
        .get('/api/signup/verify')
        .query({ token: first })
        .expect(400);

      await http().post('/api/admin/email/resend').set(as).expect(200);
      await http().post('/api/admin/email/resend').set(as).expect(200);
      const limited = await http().post('/api/admin/email/resend').set(as);
      expect(limited.status).toBe(429);
      expect((limited.body as { message: string }).message).toBe(
        'Pediste demasiados enlaces. Inténtalo de nuevo en una hora.',
      );

      await http()
        .get('/api/signup/verify')
        .query({ token: lastToken() })
        .expect(200);
      const done = await http().post('/api/admin/email/resend').set(as);
      expect(done.status).toBe(409);
    });

    it('is closed to whoever is not the owner of a business', async () => {
      await http()
        .post('/api/admin/email/resend')
        .set('X-Tenant', 'uno')
        .expect(401);
    });
  });

  it('keeps the mailbox taken after the business is deleted', async () => {
    const record = await tenants().findOne({ slug: 'tres' });
    await app.get<TenantEraser>(TENANT_ERASER).erase(String(record!._id));
    expect(await tenants().findOne({ slug: 'tres' })).toBeNull();
    const again = await signUp('tres@empresa.com', 'tres-otra-vez');
    expect(again.status).toBe(409);
  });

  it('turned off (development and tests) it neither claims the mailbox nor closes the business', async () => {
    process.env.EMAIL_VERIFICATION = 'off';
    try {
      const a = await signUp('mismo@empresa.com', 'off-a');
      const b = await signUp('mismo@empresa.com', 'off-b');
      expect(a.status).toBe(201);
      expect(b.status).toBe(201);
      await http().get('/api/catalog').set('X-Tenant', 'off-a').expect(200);
    } finally {
      process.env.EMAIL_VERIFICATION = 'on';
    }
  });
});
