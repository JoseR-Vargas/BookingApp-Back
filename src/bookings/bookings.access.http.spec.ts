import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import {
  adminAuthTestProviders,
  adminSessionCookie,
} from '../auth/admin-session.testing';
import { BookingsController } from './infrastructure/http/bookings.controller';
import { buildBookings } from './bookings.testing';

/** Which /bookings routes need an admin session and which stay public. */
describe('Bookings HTTP access control', () => {
  const TOKEN = 'a'.repeat(43);
  const ID = '507f1f77bcf86cd799439011';

  let app: INestApplication;
  let cookie: string;
  let bookings: ReturnType<typeof buildBookings>;

  beforeAll(async () => {
    bookings = buildBookings();
    const moduleRef = await Test.createTestingModule({
      controllers: [BookingsController],
      providers: [
        ...adminAuthTestProviders(),
        { provide: bookings.create.constructor, useValue: bookings.create },
        { provide: bookings.list.constructor, useValue: bookings.list },
        {
          provide: bookings.listRecentIds.constructor,
          useValue: bookings.listRecentIds,
        },
        { provide: bookings.get.constructor, useValue: bookings.get },
        { provide: bookings.update.constructor, useValue: bookings.update },
        { provide: bookings.remove.constructor, useValue: bookings.remove },
        {
          provide: bookings.getCancellation.constructor,
          useValue: bookings.getCancellation,
        },
        {
          provide: bookings.cancel.constructor,
          useValue: bookings.cancel,
        },
        {
          provide: bookings.checkSlot.constructor,
          useValue: bookings.checkSlot,
        },
        {
          provide: bookings.statistics.constructor,
          useValue: bookings.statistics,
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    cookie = await adminSessionCookie(app);
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const call = (method: string, path: string) =>
    (http() as unknown as Record<string, (p: string) => request.Test>)[method](
      path,
    );

  const protectedRoutes: [string, string][] = [
    ['get', '/api/bookings'],
    ['get', '/api/bookings/statistics'],
    ['get', `/api/bookings/${ID}`],
    ['patch', `/api/bookings/${ID}`],
    ['delete', `/api/bookings/${ID}`],
  ];

  describe('admin routes', () => {
    it('answers 401 without a session', async () => {
      for (const [method, path] of protectedRoutes) {
        await call(method, path).expect(401);
      }
    });

    it.each(['Bearer wrong-key', 'Bearer whatever'])(
      'answers 401 to "Authorization: %s" (the shared key is gone)',
      async (header) => {
        for (const [method, path] of protectedRoutes) {
          await call(method, path).set('Authorization', header).expect(401);
        }
      },
    );

    it('reaches the handler with an admin session', async () => {
      for (const [method, path] of protectedRoutes) {
        await call(method, path)
          .set('Cookie', cookie)
          .expect((res) => expect(res.status).toBeLessThan(300));
      }
    });
  });

  describe('public routes', () => {
    it('answers without any key', async () => {
      await call('post', '/api/bookings')
        .send({})
        .expect((res) => expect(res.status).toBeLessThan(500));
      await call('post', '/api/bookings/availability')
        .send({})
        .expect((res) => expect(res.status).toBeLessThan(500));
      await call('get', `/api/bookings/cancel/${TOKEN}`).expect(404);
      await call('post', `/api/bookings/cancel/${TOKEN}`).expect(404);
    });
  });
});
