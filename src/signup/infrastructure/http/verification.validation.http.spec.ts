import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import {
  adminAuthTestProviders,
  adminSessionCookie,
} from '../../../auth/admin-session.testing';
import { ok } from '../../../shared/domain/result';
import { DomainErrorFilter } from '../../../shared/infrastructure/http/domain-error.filter';
import { ResendVerificationUseCase } from '../../application/use-cases/resend-verification.use-case';
import { VerifyEmailUseCase } from '../../application/use-cases/verify-email.use-case';
import { ResendVerificationController } from './resend-verification.controller';
import { VerifyEmailController } from './verify-email.controller';

const INVALID = (fields: string[]) => ({
  statusCode: 400,
  message: 'Datos inválidos.',
  fields,
});

/** The link of confirmation and its "send it again" check their input first (spec 42, S3). */
describe('email verification input validation', () => {
  let app: INestApplication;
  let cookie: string;
  const verify = jest.fn();
  const resend = jest.fn();

  beforeEach(async () => {
    verify.mockReset().mockResolvedValue(ok({ slug: 'mi-local' }));
    resend.mockReset().mockResolvedValue(ok(true));
    const moduleRef = await Test.createTestingModule({
      controllers: [VerifyEmailController, ResendVerificationController],
      providers: [
        ...adminAuthTestProviders(),
        { provide: VerifyEmailUseCase, useValue: { execute: verify } },
        { provide: ResendVerificationUseCase, useValue: { execute: resend } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new DomainErrorFilter());
    await app.init();
    cookie = await adminSessionCookie(app);
  });

  afterEach(() => app.close());

  const http = () => request(app.getHttpServer());

  describe('GET /api/signup/verify', () => {
    it('passes a token to the use case', async () => {
      const res = await http()
        .get('/api/signup/verify?token=abc&extra=1')
        .expect(200);
      expect(res.body).toEqual({ ok: true, slug: 'mi-local' });
      expect(verify).toHaveBeenCalledWith('abc');
    });

    it.each([
      ['?token[$ne]=x', ['token']],
      ['?token=a&token=b', ['token']],
      [`?token=${'t'.repeat(129)}`, ['token']],
    ])('answers 400 Datos inválidos for %s', async (query, fields) => {
      const res = await http().get(`/api/signup/verify${query}`).expect(400);
      expect(res.body).toEqual(INVALID(fields));
      expect(verify).not.toHaveBeenCalled();
    });
  });

  describe('POST /api/admin/email/resend', () => {
    it('sends the link again with an empty body', async () => {
      await http()
        .post('/api/admin/email/resend')
        .set('Cookie', cookie)
        .send({ anything: 'dropped' })
        .expect(200);
      expect(resend).toHaveBeenCalledTimes(1);
    });

    it('answers 400 Datos inválidos to a body that is not an object', async () => {
      const res = await http()
        .post('/api/admin/email/resend')
        .set('Cookie', cookie)
        .set('Content-Type', 'application/json')
        .send('[1,2]')
        .expect(400);
      expect(res.body).toEqual(INVALID([]));
      expect(resend).not.toHaveBeenCalled();
    });
  });
});
