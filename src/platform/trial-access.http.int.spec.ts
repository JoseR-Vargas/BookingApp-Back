// Extending or restarting the trial of a business keeps it open to the public: since the trial is a
// subscription (spec 33), its period decides the access. Real application, integration database.
process.env.MONGO_URI =
  'mongodb://localhost:27018/booking_trial_access_int_test';
process.env.PLATFORM_API_KEY = 'trial-access-int-key';
process.env.PUBLIC_RATE_LIMIT_PER_MINUTE = '1000';

import { NestExpressApplication } from '@nestjs/platform-express';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Connection, Types } from 'mongoose';
import * as request from 'supertest';
import { AppModule } from '../app.module';
import { configureApp } from '../main';
import { TENANT_ACCESS_GATE } from '../tenancy/application/ports/tenant-access-gate.port';
import { TenantService } from '../tenancy/application/tenant.service';

const OWNER = { 'x-platform-key': 'trial-access-int-key' };
const DAY = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY);

describe('the trial the owner changes by hand decides the access (integration)', () => {
  let app: NestExpressApplication;
  let connection: Connection;
  const http = () => request(app.getHttpServer());
  const subscriptionOf = (id: string) =>
    connection
      .collection('subscriptions')
      .findOne({ tenantId: new Types.ObjectId(id) });
  const publicStatus = async (slug: string) => {
    // The gate remembers its answer for seconds.
    app
      .get<{ remembered: Map<string, unknown> }>(TENANT_ACCESS_GATE)
      .remembered.clear();
    return (await http().get('/api/catalog').set('X-Tenant', slug)).status;
  };

  /** A business whose trial and subscription end at `endsAt`. */
  const business = async (
    slug: string,
    endsAt: Date,
    subscription: Record<string, unknown> = {},
  ): Promise<string> => {
    const created = await app
      .get(TenantService)
      .create({ slug, name: `[TEST] ${slug}` });
    if (!created.ok) throw created.error;
    const { id } = created.value;
    await connection
      .collection('tenants')
      .updateOne(
        { _id: new Types.ObjectId(id) },
        { $set: { trialEndsAt: endsAt } },
      );
    await connection.collection('subscriptions').insertOne({
      tenantId: new Types.ObjectId(id),
      planId: 'pro',
      status: 'trialing',
      currentPeriodEnd: endsAt,
      cancelAtPeriodEnd: false,
      externalPaymentId: null,
      createdAt: inDays(-30),
      updatedAt: inDays(-30),
      ...subscription,
    });
    return id;
  };

  beforeAll(async () => {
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
  }, 60000);

  afterAll(async () => {
    await connection.dropDatabase();
    await app.close();
  });

  it('reactivating an expired trial opens the business again', async () => {
    const id = await business('vencido', inDays(-3));
    expect(await publicStatus('vencido')).toBe(404);

    const res = await http()
      .post(`/api/platform/tenants/${id}/reactivate`)
      .set(OWNER);

    expect(res.status).toBeLessThan(300);
    expect(await publicStatus('vencido')).toBe(200);
    const tenant = await connection
      .collection('tenants')
      .findOne({ slug: 'vencido' });
    expect((await subscriptionOf(id))!.currentPeriodEnd).toEqual(
      tenant!.trialEndsAt,
    );
  });

  it('extending a trial moves the end of its subscription', async () => {
    const endsAt = inDays(2);
    const id = await business('en-prueba', endsAt);

    const res = await http()
      .post(`/api/platform/tenants/${id}/trial`)
      .set(OWNER)
      .send({ days: 7 });

    expect(res.status).toBeLessThan(300);
    expect((await subscriptionOf(id))!.currentPeriodEnd).toEqual(
      new Date(endsAt.getTime() + 7 * DAY),
    );
  });

  it.each([
    ['a paid subscription', 'pago', { status: 'active' }],
    ['a trial the gateway charges', 'tarjeta', { externalPaymentId: 'mp-1' }],
  ])('never moves the period of %s', async (_name, slug, subscription) => {
    const endsAt = inDays(2);
    const id = await business(slug, endsAt, subscription);

    await http()
      .post(`/api/platform/tenants/${id}/trial`)
      .set(OWNER)
      .send({ days: 7 });

    expect((await subscriptionOf(id))!.currentPeriodEnd).toEqual(endsAt);
  });
});
