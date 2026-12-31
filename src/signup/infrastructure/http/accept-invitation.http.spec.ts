import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { err, ok } from '../../../shared/domain/result';
import { DomainErrorFilter } from '../../../shared/infrastructure/http/domain-error.filter';
import { AcceptInvitationUseCase } from '../../application/use-cases/accept-invitation.use-case';
import { InvalidInvitationLink } from '../../domain/invitation.errors';
import { AcceptInvitationController } from './accept-invitation.controller';

const INVALID = (fields: string[]) => ({
  statusCode: 400,
  message: 'Datos inválidos.',
  fields,
});

/** `POST /api/admin/invitation/accept` (spec 51): public, zod first, then the use case. */
describe('POST /api/admin/invitation/accept', () => {
  let app: INestApplication;
  const accept = jest.fn();

  beforeEach(async () => {
    accept.mockReset().mockResolvedValue(ok(undefined));
    const moduleRef = await Test.createTestingModule({
      controllers: [AcceptInvitationController],
      providers: [
        { provide: AcceptInvitationUseCase, useValue: { execute: accept } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new DomainErrorFilter());
    await app.init();
  });

  afterEach(() => app.close());

  const post = (body: unknown) =>
    request(app.getHttpServer() as never)
      .post('/api/admin/invitation/accept')
      .send(body as object);

  it('answers 200 with the message of the spec and passes the token and the password, nothing else', async () => {
    const res = await post({
      token: 'abc',
      password: 'a'.repeat(10),
      role: 'owner',
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: 'Listo. Ya puedes entrar a tu negocio.',
    });
    expect(accept).toHaveBeenCalledWith({
      token: 'abc',
      password: 'a'.repeat(10),
    });
  });

  it('accepts a password of 128 characters', async () => {
    await post({ token: 'abc', password: 'a'.repeat(128) }).expect(200);
  });

  it.each([
    [
      'a password of 9 characters',
      { token: 'abc', password: 'a'.repeat(9) },
      ['password'],
    ],
    [
      'a password of 129 characters',
      { token: 'abc', password: 'a'.repeat(129) },
      ['password'],
    ],
    ['no password', { token: 'abc' }, ['password']],
    ['no token', { password: 'a'.repeat(10) }, ['token']],
    [
      'an operator as the token',
      { token: { $ne: 'x' }, password: 'a'.repeat(10) },
      ['token'],
    ],
    [
      'a token too long',
      { token: 'x'.repeat(129), password: 'a'.repeat(10) },
      ['token'],
    ],
  ])(
    'answers 400 for %s and never calls the use case',
    async (_n, body, fields) => {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(res.body).toEqual(INVALID(fields));
      expect(accept).not.toHaveBeenCalled();
    },
  );

  it('answers 400 with the message of the spec for a link that does not serve', async () => {
    accept.mockResolvedValue(err(new InvalidInvitationLink()));
    const res = await post({ token: 'abc', password: 'a'.repeat(10) });
    expect(res.status).toBe(400);
    expect((res.body as { message: string }).message).toBe(
      'El enlace no es válido o ya venció. Pide uno nuevo al administrador de BookingApp.',
    );
  });
});
