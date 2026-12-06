// The trial with a card against the real application and the integration database (spec 35): the
// business is born closed, the gateway's notice opens it, and the first charge makes it active.
process.env.MONGO_URI = 'mongodb://localhost:27018/booking_card_int_test';
process.env.ADMIN_API_KEY = 'card-int-key';
process.env.ADMIN_USERNAME = '';
process.env.SIGNUP_RATE_LIMIT_MAX = '1000';
process.env.PAYMENT_GATEWAY = 'fake';
process.env.PAYMENT_WEBHOOK_SECRET = 'card-int-secret';

import { NestExpressApplication } from '@nestjs/platform-express';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Connection } from 'mongoose';
import * as request from 'supertest';
import { AppModule } from '../app.module';
import { configureApp } from '../main';
import { TENANT_ACCESS_GATE } from '../tenancy/application/ports/tenant-access-gate.port';
import { TenantService } from '../tenancy/application/tenant.service';
import { PAYMENT_GATEWAY } from '../payments/application/ports/payment-gateway.port';
import {
  FakePaymentGateway,
  signFakeWebhook,
} from '../payments/infrastructure/fake/fake-payment.gateway';

const PASSWORD = 'a-long-password';
const SECRET = 'card-int-secret';

describe('The trial with a card (integration)', () => {
  let app: NestExpressApplication;
  let connection: Connection;
  const http = () => request(app.getHttpServer());
  const tenants = () => connection.collection('tenants');

  const signUp = (email: string, slug: string, planId?: string) =>
    http()
      .post('/api/signup')
      .send({
        businessName: `Negocio ${slug}`,
        adminName: 'Ana',
        email,
        password: PASSWORD,
        slug,
        ...(planId ? { planId } : {}),
      });
  const cookieOf = (res: request.Response) =>
    (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  const notify = (event: Record<string, unknown>) => {
    const rawBody = JSON.stringify(event);
    return http()
      .post('/api/webhooks/payments')
      .set('Content-Type', 'application/json')
      .set('x-payment-signature', signFakeWebhook(SECRET, rawBody))
      .send(rawBody);
  };
  const forget = () =>
    (
      app.get(TENANT_ACCESS_GATE) as unknown as {
        remembered: Map<string, unknown>;
      }
    ).remembered.clear();

  beforeAll(async () => {
    process.env.SIGNUP_TRIAL = 'card';
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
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
    await connection.dropDatabase();
    await app.close();
  });

  it('is born closed to the public, with the panel open, asking for a plan, and answers where to authorize the card', async () => {
    const res = await signUp('uno@empresa.com', 'uno', 'negocio');
    expect(res.status).toBe(201);
    expect((res.body as { checkoutUrl: string }).checkoutUrl).toContain(
      'plan=negocio',
    );
    expect((res.body as { checkoutUrl: string }).checkoutUrl).toContain(
      'tenant=uno',
    );

    const record = await tenants().findOne({ slug: 'uno' });
    expect(record).toMatchObject({
      requiresCard: true,
      trialEndsAt: null,
      bookingQuota: null,
    });
    expect(record!.emailVerifiedAt).toBeUndefined();
    expect(
      await connection.collection('subscriptions').countDocuments({}),
    ).toBe(0);

    const closed = await http().get('/api/catalog').set('X-Tenant', 'uno');
    expect(closed.status).toBe(404);
    const session = await http()
      .get('/api/admin/session')
      .set({ 'X-Tenant': 'uno', Cookie: cookieOf(res) })
      .expect(200);
    expect(session.body).toMatchObject({ planRequired: true, plan: null });
  });

  it('opens when the gateway says the trial started, and is a trial that renews by itself', async () => {
    const res = await signUp('dos@empresa.com', 'dos');
    const cookie = cookieOf(res);
    const firstCharge = new Date(Date.now() + 21 * 86_400_000).toISOString();

    const accepted = await notify({
      id: 'evt_trial_dos',
      type: 'subscription.trial_started',
      tenantSlug: 'dos',
      planId: 'pro',
      externalPaymentId: 'fake_pay_dos_pro',
      currentPeriodEnd: firstCharge,
    });
    expect(accepted.status).toBe(200);
    forget();

    await http().get('/api/catalog').set('X-Tenant', 'dos').expect(200);
    const session = await http()
      .get('/api/admin/session')
      .set({ 'X-Tenant': 'dos', Cookie: cookie })
      .expect(200);
    expect(session.body).toMatchObject({
      planRequired: false,
      plan: {
        planId: 'pro',
        status: 'trialing',
        autoRenew: true,
        currentPeriodEnd: firstCharge,
      },
    });
  });

  it('becomes active with the first charge, and past_due when it is rejected', async () => {
    await signUp('tres@empresa.com', 'tres');
    const as = (cookie: string) => ({ 'X-Tenant': 'tres', Cookie: cookie });
    const cookie = cookieOf(
      await http()
        .post('/api/admin/session')
        .set('X-Tenant', 'tres')
        .send({ email: 'tres@empresa.com', password: PASSWORD }),
    );
    await notify({
      id: 'evt_t3a',
      type: 'subscription.trial_started',
      tenantSlug: 'tres',
      planId: 'pro',
      externalPaymentId: 'fake_pay_tres_pro',
      currentPeriodEnd: new Date(Date.now() + 86_400_000).toISOString(),
    });
    await notify({
      id: 'evt_t3b',
      type: 'payment.succeeded',
      tenantSlug: 'tres',
      planId: 'pro',
      externalPaymentId: 'fake_pay_tres_pro',
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    });
    forget();
    const active = await http()
      .get('/api/admin/session')
      .set(as(cookie))
      .expect(200);
    expect(active.body).toMatchObject({
      plan: { status: 'active', planId: 'pro' },
    });

    await notify({ id: 'evt_t3c', type: 'payment.failed', tenantSlug: 'tres' });
    const late = await http()
      .get('/api/admin/session')
      .set(as(cookie))
      .expect(200);
    expect(late.body).toMatchObject({ plan: { status: 'past_due' } });
    await http().get('/api/catalog').set('X-Tenant', 'tres').expect(200);
  });

  it('lets the owner choose the plan from the panel when the card was not authorized at the signup', async () => {
    const res = await signUp('cuatro@empresa.com', 'cuatro');
    const cookie = cookieOf(res);
    const as = { 'X-Tenant': 'cuatro', Cookie: cookie };
    const first = await http()
      .post('/api/admin/subscription/checkout')
      .set(as)
      .send({ planId: 'pro' })
      .expect(200);
    expect((first.body as { checkoutUrl: string }).checkoutUrl).toContain(
      'payment=fake_pay_cuatro_pro',
    );
  });

  it('keeps one business per mailbox', async () => {
    const again = await signUp('UNO+x@empresa.com', 'otro');
    expect(again.status).toBe(409);
  });

  it('opens the business when the owner comes back from the payment page, with no notice from the gateway', async () => {
    const res = await signUp('cinco@empresa.com', 'cinco');
    const as = { 'X-Tenant': 'cinco', Cookie: cookieOf(res) };
    await http().get('/api/catalog').set('X-Tenant', 'cinco').expect(404);

    // The gateway knows the subscription (the owner authorized the card) but sent no notice.
    const gateway = app.get<FakePaymentGateway>(PAYMENT_GATEWAY);
    gateway.states.set('pre_cinco', {
      status: 'active',
      metadata: { tenant: 'cinco', plan: 'pro' },
      nextPaymentDate: new Date(Date.now() + 21 * 86_400_000),
      chargedCount: 0,
    });
    const confirmed = await http()
      .post('/api/admin/subscription/confirm')
      .set(as)
      .send({ preapprovalId: 'pre_cinco' });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body).toMatchObject({
      confirmed: true,
      subscription: { planId: 'pro', status: 'trialing', autoRenew: true },
    });

    forget();
    await http().get('/api/catalog').set('X-Tenant', 'cinco').expect(200);
    const session = await http().get('/api/admin/session').set(as).expect(200);
    expect(session.body).toMatchObject({
      planRequired: false,
      plan: { status: 'trialing', autoRenew: true },
    });
  });

  it('refuses to confirm a subscription made for another business', async () => {
    const res = await signUp('seis@empresa.com', 'seis');
    const as = { 'X-Tenant': 'seis', Cookie: cookieOf(res) };
    app.get<FakePaymentGateway>(PAYMENT_GATEWAY).states.set('pre_ajena', {
      status: 'active',
      metadata: { tenant: 'cinco', plan: 'pro' },
      nextPaymentDate: new Date(Date.now() + 21 * 86_400_000),
      chargedCount: 0,
    });
    await http()
      .post('/api/admin/subscription/confirm')
      .set(as)
      .send({ preapprovalId: 'pre_ajena' })
      .expect(403);
    expect(
      await connection
        .collection('subscriptions')
        .countDocuments({ planId: 'pro', externalPaymentId: 'pre_ajena' }),
    ).toBe(0);
  });

  it('opens the business without any id: the gateway is asked which subscription is of the business', async () => {
    const res = await signUp('siete@empresa.com', 'siete');
    const as = { 'X-Tenant': 'siete', Cookie: cookieOf(res) };
    const none = await http()
      .post('/api/admin/subscription/confirm')
      .set(as)
      .send({});
    expect(none.body).toMatchObject({ confirmed: false });

    app.get<FakePaymentGateway>(PAYMENT_GATEWAY).states.set('pre_siete', {
      status: 'active',
      metadata: { tenant: 'siete', plan: 'pro' },
      nextPaymentDate: new Date(Date.now() + 21 * 86_400_000),
      chargedCount: 0,
    });
    const found = await http()
      .post('/api/admin/subscription/confirm')
      .set(as)
      .send({});
    expect(found.body).toMatchObject({
      confirmed: true,
      subscription: { planId: 'pro', status: 'trialing', autoRenew: true },
    });
    forget();
    await http().get('/api/catalog').set('X-Tenant', 'siete').expect(200);
  });

  it('the dashboard of a business that still waits for its plan reads its bookings; the public cannot book', async () => {
    const res = await signUp('ocho@empresa.com', 'ocho');
    const as = { 'X-Tenant': 'ocho', Cookie: cookieOf(res) };
    await http().get('/api/catalog').set('X-Tenant', 'ocho').expect(404);

    // The dashboard: the list, the statistics and the poll answer (they were 404 and showed three error toasts).
    await http().get('/api/bookings').set(as).expect(200);
    await http().get('/api/bookings/statistics').set(as).expect(200);
    await http().get('/api/bookings/ids').set(as).expect(200);
    // Guarded like the rest of the panel: no session, no data.
    expect(
      (await http().get('/api/bookings').set('X-Tenant', 'ocho')).status,
    ).toBe(401);
    // The public stays out.
    await http()
      .post('/api/bookings')
      .set('X-Tenant', 'ocho')
      .send({})
      .expect(404);
    await http()
      .get('/api/bookings/cancel/some-token')
      .set('X-Tenant', 'ocho')
      .expect(404);
  });
});
