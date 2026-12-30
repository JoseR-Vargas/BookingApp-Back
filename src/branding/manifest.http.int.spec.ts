// The manifest of the app of a business against the real application and the integration database (spec 37).
process.env.MONGO_URI = 'mongodb://localhost:27018/booking_manifest_int_test';
process.env.PAYMENT_GATEWAY = 'fake';
process.env.PAYMENT_WEBHOOK_SECRET = 'manifest-int-secret';

import { NestExpressApplication } from '@nestjs/platform-express';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Connection, Types } from 'mongoose';
import * as request from 'supertest';
import { AppModule } from '../app.module';
import { configureApp } from '../main';
import { TENANT_ACCESS_GATE } from '../tenancy/application/ports/tenant-access-gate.port';
import { TenantService } from '../tenancy/application/tenant.service';

describe('The manifest of the app of a business (integration)', () => {
  let app: NestExpressApplication;
  let connection: Connection;
  const http = () => request(app.getHttpServer());
  const tenants = () => connection.collection('tenants');
  const idOf = async (slug: string): Promise<Types.ObjectId> =>
    (await tenants().findOne({ slug }))!._id as Types.ObjectId;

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
    const service = app.get(TenantService);
    await service.create({ slug: 'sur', name: 'Sur' });
    await tenants().updateOne({ slug: 'sur' }, { $set: { isDefault: true } });
    await service.create({ slug: 'norte', name: 'Norte' });
    await service.create({ slug: 'vencido', name: 'Vencido' });
    await tenants().updateOne(
      { slug: 'vencido' },
      { $set: { trialEndsAt: new Date('2020-01-01T00:00:00.000Z') } },
    );
    // Only the business Sur saved a branding, with a logo.
    await connection.collection('branding').insertOne({
      key: 'branding',
      tenantId: await idOf('sur'),
      businessName: 'Barbería Sur',
      colors: {
        accent: '#112233',
        background: '#ffeedd',
        text: '#000000',
        button: null,
      },
      logo: {
        mimeType: 'image/png',
        data: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
        updatedAt: new Date('2026-12-01T10:00:00.000Z'),
      },
    });
    (
      app.get(TENANT_ACCESS_GATE) as unknown as {
        remembered: Map<string, unknown>;
      }
    ).remembered.clear();
  }, 60000);

  afterAll(async () => {
    await connection.dropDatabase();
    await app.close();
  });

  it('answers the manifest of the business that is asked for, with no session', async () => {
    const res = await http().get('/api/manifest?tenant=sur');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/manifest+json');
    expect(res.body).toMatchObject({
      id: '/n/sur/admin',
      name: 'Barbería Sur Panel',
      start_url: '/n/sur/admin',
      scope: '/n/sur/admin',
      display: 'standalone',
      theme_color: '#112233',
      background_color: '#ffeedd',
    });
    expect((res.body as { icons: { src: string }[] }).icons[0].src).toBe(
      `/api/branding/logo?tenant=sur&v=${new Date('2026-12-01T10:00:00.000Z').getTime()}`,
    );
  });

  it('the icon of the manifest is really the logo of that business, reachable without a header', async () => {
    const res = await http().get('/api/branding/logo?tenant=sur');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
  });

  it('never gives the logo of one business to another: Norte has none and gets the icons of BookingApp', async () => {
    const res = await http().get('/api/manifest?tenant=norte');
    expect(res.status).toBe(200);
    const body = res.body as {
      name: string;
      start_url: string;
      icons: { src: string }[];
    };
    expect(body.name).toBe('Norte Panel');
    expect(body.start_url).toBe('/n/norte/admin');
    expect(body.icons.map((icon) => icon.src)).toEqual([
      '/icon-192.png',
      '/icon-512.png',
      '/icon-maskable-512.png',
    ]);
    await http().get('/api/branding/logo?tenant=norte').expect(404);
  });

  it('answers 404 for a business that does not exist and for one that does not answer', async () => {
    await http().get('/api/manifest?tenant=no-existe').expect(404);
    await http().get('/api/manifest?tenant=vencido').expect(404);
  });

  it('answers the client app of the business with app=client, starting at its public page (spec 50)', async () => {
    const res = await http().get('/api/manifest?tenant=sur&app=client');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/manifest+json');
    expect(res.body).toMatchObject({
      id: '/n/sur',
      name: 'Barbería Sur',
      start_url: '/n/sur',
      scope: '/n/sur',
      display: 'standalone',
    });
  });

  it('answers the panel app with app=panel, the same as with no app (spec 50)', async () => {
    const named = await http().get('/api/manifest?tenant=sur&app=panel');
    const plain = await http().get('/api/manifest?tenant=sur');
    expect(named.status).toBe(200);
    expect(named.body).toEqual(plain.body);
  });

  it('answers 400 for an unknown app (spec 50)', async () => {
    await http().get('/api/manifest?tenant=sur&app=otra').expect(400);
  });

  it('answers 404 for the client app of a business that does not exist or does not answer (spec 50)', async () => {
    await http().get('/api/manifest?tenant=no-existe&app=client').expect(404);
    await http().get('/api/manifest?tenant=vencido&app=client').expect(404);
  });
});
