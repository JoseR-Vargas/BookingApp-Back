// The sitemap of the businesses against the real application and the
// integration database (spec 45): public, without a business, and listing only
// the businesses that can take bookings.
process.env.MONGO_URI = 'mongodb://localhost:27018/booking_seo_int_test';
process.env.PUBLIC_APP_URL = 'https://bookingapp.lat/';

import { NestExpressApplication } from '@nestjs/platform-express';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Connection } from 'mongoose';
import * as request from 'supertest';
import { AppModule } from '../app.module';
import { adminSessionCookie } from '../auth/admin-session.testing';
import { configureApp } from '../main';
import { TenantService } from '../tenancy/application/tenant.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const SITEMAP = '/api/seo/sitemap.xml';

describe('GET /api/seo/sitemap.xml (integration)', () => {
  let app: NestExpressApplication;
  let connection: Connection;
  const http = () => request(app.getHttpServer());
  const tenants = () => connection.collection('tenants');

  /** Gives a business one active service through the panel of its owner. */
  async function withService(slug: string): Promise<void> {
    const as = {
      'X-Tenant': slug,
      Cookie: await adminSessionCookie(app, slug),
    };
    const professional = await http()
      .post('/api/admin/professionals')
      .set(as)
      .send({ name: 'Luis', specialty: 'Barber', experience: '3 years' })
      .expect(201);
    await http()
      .post('/api/admin/services')
      .set(as)
      .send({
        name: 'Corte',
        description: 'Corte',
        price: 1000,
        duration: 30,
        professionals: [(professional.body as { id: string }).id],
      })
      .expect(201);
  }

  /** Puts a business in a state and makes the application forget the cached one. */
  async function patch(slug: string, set: Record<string, unknown>) {
    await tenants().updateOne({ slug }, { $set: set });
    app.get(TenantService).invalidate(slug);
  }

  const locs = (xml: string): string[] =>
    [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]);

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

    const service = app.get(TenantService);
    const slugs = [
      'portada',
      'abierto',
      'suspendido',
      'vencido',
      'sinverificar',
      'sinplan',
      'tope',
      'vacio',
    ];
    for (const slug of slugs) {
      await service.create({ slug, name: slug });
    }
    // Every business but the empty one offers a service, so each one is left
    // out by its own condition only.
    for (const slug of slugs.filter((s) => s !== 'vacio')) {
      await withService(slug);
    }
    const future = new Date(Date.now() + 10 * DAY_MS);
    await patch('portada', { isDefault: true });
    await patch('abierto', { trialEndsAt: future, bookingQuota: 50 });
    await patch('suspendido', { status: 'suspended' });
    await patch('vencido', { trialEndsAt: new Date(Date.now() - DAY_MS) });
    await patch('sinverificar', { emailVerifiedAt: null });
    await patch('sinplan', { requiresCard: true });
    await patch('tope', { trialEndsAt: future, bookingQuota: 0 });
  }, 60000);

  afterAll(async () => {
    await connection.dropDatabase();
    await app.close();
  });

  it('answers XML without a business, cacheable for an hour', async () => {
    const res = await http().get(SITEMAP).expect(200);

    expect(res.headers['content-type']).toBe('application/xml; charset=utf-8');
    expect(res.headers['cache-control']).toBe(
      'public, max-age=3600, s-maxage=3600',
    );
    expect(res.text.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(
      true,
    );
  });

  it('lists the site pages and only the open business, with absolute URLs', async () => {
    const res = await http().get(SITEMAP).expect(200);

    expect(locs(res.text)).toEqual([
      'https://bookingapp.lat/',
      'https://bookingapp.lat/terminos',
      'https://bookingapp.lat/privacidad',
      'https://bookingapp.lat/n/abierto',
    ]);
    for (const left of [
      'portada',
      'suspendido',
      'vencido',
      'sinverificar',
      'sinplan',
      'tope',
      'vacio',
    ]) {
      expect(res.text).not.toContain(`/n/${left}<`);
    }
  });

  it('is out of the tenant middleware: an unknown X-Tenant does not turn it into a 404', async () => {
    const res = await http()
      .get(SITEMAP)
      .set('X-Tenant', 'no-existe')
      .expect(200);

    expect(locs(res.text)).toContain('https://bookingapp.lat/n/abierto');
  });

  it('answers 503 without a valid PUBLIC_APP_URL', async () => {
    const saved = process.env.PUBLIC_APP_URL;
    process.env.PUBLIC_APP_URL = 'not-a-url';
    try {
      const res = await http().get(SITEMAP).expect(503);
      expect(res.text).not.toContain('<urlset');
      expect(res.headers['content-type']).toMatch(/^application\/json/);
      expect((res.body as { message: string }).message).toBe(
        'La URL pública del sitio no está configurada.',
      );
      expect(res.headers['cache-control']).not.toBe(
        'public, max-age=3600, s-maxage=3600',
      );
      delete process.env.PUBLIC_APP_URL;
      await http().get(SITEMAP).expect(503);
    } finally {
      process.env.PUBLIC_APP_URL = saved;
    }
  });
});
