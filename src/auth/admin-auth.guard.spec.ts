import { Server } from 'node:http';
import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import * as request from 'supertest';
import { DomainErrorFilter } from '../shared/infrastructure/http/domain-error.filter';
import { tenantScopeStorage } from '../shared/infrastructure/tenancy/tenant-scope.storage';
import { AdminAuthGuard } from './admin-auth.guard';
import {
  adminAuthTestProviders,
  adminSessionCookie,
} from './admin-session.testing';

@Controller('probe')
@UseGuards(AdminAuthGuard)
class ProbeController {
  @Get()
  read() {
    return { ok: true };
  }
}

const UNAUTHORIZED = {
  statusCode: 401,
  message: 'Invalid or missing admin key',
  error: 'Unauthorized',
};

/** The admin guard accepts only the session cookie of an account (spec 41, S5). */
describe('AdminAuthGuard', () => {
  let app: INestApplication;
  const server = () => request(app.getHttpServer() as Server);
  const business = (slug: string) => ({ tenantId: slug, slug });

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ProbeController],
      providers: adminAuthTestProviders(),
    }).compile();
    app = moduleRef.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const slug = String(req.headers['x-tenant'] ?? 'biz-a');
      tenantScopeStorage.run(business(slug), next);
    });
    app.useGlobalFilters(new DomainErrorFilter());
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterEach(() => app.close());

  it('lets in the session cookie of an account of the business', async () => {
    const cookie = await adminSessionCookie(app, business('biz-a'));
    await server().get('/api/probe').set('Cookie', cookie).expect(200);
  });

  it('answers 401 without credentials', async () => {
    const res = await server().get('/api/probe').expect(401);
    expect(res.body).toEqual(UNAUTHORIZED);
  });

  it.each([
    'Bearer anything',
    'Bearer test-admin-key',
    'bearer whatever',
    'Bearer ',
    'Basic dXNlcjpwYXNz',
  ])('answers 401 to "Authorization: %s"', async (header) => {
    const res = await server()
      .get('/api/probe')
      .set('Authorization', header)
      .expect(401);
    expect(res.body).toEqual(UNAUTHORIZED);
  });

  it('answers 401 to a real session token sent as a Bearer token', async () => {
    const cookie = await adminSessionCookie(app, business('biz-a'));
    const token = cookie.split('=')[1];
    await server()
      .get('/api/probe')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  it('answers 401 to the session of another business', async () => {
    const cookie = await adminSessionCookie(app, business('biz-b'));
    await server()
      .get('/api/probe')
      .set('X-Tenant', 'biz-a')
      .set('Cookie', cookie)
      .expect(401);
  });
});
