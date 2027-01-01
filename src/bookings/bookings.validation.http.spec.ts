import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { PUBLIC_RATE_LIMITER } from '../shared/application/rate-limiter.port';
import { adminAuthTestProviders } from '../auth/admin-session.testing';
import { buildBookings, businessClock } from './bookings.testing';
import { BookingsController } from './infrastructure/http/bookings.controller';

const INVALID = (fields: string[]) => ({
  statusCode: 400,
  message: 'Datos inválidos.',
  fields,
});

/** A booking the in-memory catalog accepts: Monday 2999-01-05 at 10:00 with Alex. */
const valid = (over: Record<string, unknown> = {}) => ({
  client: {
    name: 'Juan Pérez',
    id: '',
    email: 'juan@example.com',
    phone: '1234567890',
  },
  services: [{ id: 'corte' }],
  professional: { id: 'alex', name: 'Alex García' },
  date: '2999-01-05',
  time: '10:00',
  notes: '',
  status: 'confirmed',
  ...over,
});

const client = (over: Record<string, unknown>) => ({
  client: { ...valid().client, ...over },
});

/** The public doors of the bookings validate types and lengths before the use cases (spec 42, S1-S2). */
describe('Bookings HTTP input validation', () => {
  let app: INestApplication;
  let bookings: ReturnType<typeof buildBookings>;

  const http = () => request(app.getHttpServer());
  const stored = () => bookings.repository.findAll();

  beforeEach(async () => {
    bookings = buildBookings({ clock: businessClock('2999-01-01', '09:00') });
    const moduleRef = await Test.createTestingModule({
      controllers: [BookingsController],
      providers: [
        ...adminAuthTestProviders(),
        ...[
          bookings.create,
          bookings.list,
          bookings.listRecentIds,
          bookings.get,
          bookings.update,
          bookings.remove,
          bookings.getCancellation,
          bookings.cancel,
          bookings.checkSlot,
          bookings.statistics,
        ].map((useCase) => ({
          provide: useCase.constructor,
          useValue: useCase,
        })),
        {
          provide: PUBLIC_RATE_LIMITER,
          useValue: {
            tryConsume: () => Promise.resolve(true),
            retryAfter: () => Promise.resolve(0),
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  describe('POST /api/bookings', () => {
    it('takes a booking with notes of 500 characters', async () => {
      await http()
        .post('/api/bookings')
        .send(valid({ notes: 'x'.repeat(500) }))
        .expect(201);
      expect(await stored()).toHaveLength(1);
    });

    it('takes a booking without email (an empty one) and drops unknown keys', async () => {
      await http()
        .post('/api/bookings')
        .send({
          ...valid(client({ email: '', $where: '1' })),
          extra: 'x',
        })
        .expect(201);
      const [booking] = await stored();
      expect(booking.client).not.toHaveProperty('$where');
      expect(booking).not.toHaveProperty('extra');
    });

    describe('services without professional (spec 52)', () => {
      const alone = (professional?: unknown) => ({
        ...valid({ services: [{ id: 'cancha' }] }),
        professional,
      });

      it.each([
        ['absent', undefined],
        ['null', null],
      ])(
        'takes a booking with the professional %s',
        async (_, professional) => {
          const res = await http()
            .post('/api/bookings')
            .send(alone(professional))
            .expect(201);
          expect(res.body).toMatchObject({
            professional: null,
            location: { id: 'principal' },
            slots: ['10:00', '10:30'],
          });
          expect(await stored()).toHaveLength(1);
        },
      );

      it('refuses a professional that only has a name, instead of dropping it', async () => {
        const res = await http()
          .post('/api/bookings')
          .send(alone({ name: 'Alex García' }))
          .expect(400);
        expect((res.body as { message: string }).message).toBe(
          'Error de validación: el servicio se reserva sin profesional',
        );
        expect(await stored()).toHaveLength(0);
      });
    });

    it.each([
      ['notes of 501 characters', valid({ notes: 'x'.repeat(501) }), ['notes']],
      [
        'a name of 81 characters',
        valid(client({ name: 'n'.repeat(81) })),
        ['name'],
      ],
      ['an empty name', valid(client({ name: '' })), ['name']],
      [
        'a phone of 31 characters',
        valid(client({ phone: '1'.repeat(31) })),
        ['phone'],
      ],
      ['an invalid email', valid(client({ email: 'not-an-email' })), ['email']],
      [
        'an email of 255 characters',
        valid(client({ email: `${'a'.repeat(243)}@example.com` })),
        ['email'],
      ],
      [
        'a date that is not YYYY-MM-DD',
        valid({ date: '05/01/2999' }),
        ['date'],
      ],
      ['a time that is not HH:MM', valid({ time: '9:00' }), ['time']],
      [
        'a malformed professional id',
        valid({ professional: { id: 'a b' } }),
        ['id'],
      ],
      ['a malformed service id', valid({ services: [{ id: '../x' }] }), ['id']],
      [
        'services that are not a list',
        valid({ services: 'corte' }),
        ['services'],
      ],
      [
        '{"$gt": ""} as the name',
        valid(client({ name: { $gt: '' } })),
        ['name'],
      ],
      [
        '{"$gt": ""} as the phone',
        valid(client({ phone: { $gt: '' } })),
        ['phone'],
      ],
      ['{"$gt": ""} as the date', valid({ date: { $gt: '' } }), ['date']],
      [
        '{"$ne": null} as the professional id',
        valid({ professional: { id: { $ne: null } } }),
        ['id'],
      ],
      ['a number as the notes', valid({ notes: 5 }), ['notes']],
      [
        'a phone and notes too long',
        { ...valid(client({ phone: '1'.repeat(31) })), notes: 'x'.repeat(501) },
        ['phone', 'notes'],
      ],
    ])(
      'answers 400 with the fields for %s and stores nothing',
      async (_name, body, fields) => {
        const res = await http().post('/api/bookings').send(body);
        expect(res.status).toBe(400);
        expect(res.body).toEqual(INVALID(fields));
        expect(await stored()).toEqual([]);
      },
    );

    it('answers a 500 without the internal message, and logs the detail', async () => {
      const logged = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      jest
        .spyOn(bookings.create, 'execute')
        .mockRejectedValue(new Error('E11000 duplicate key secret-detail'));

      const res = await http().post('/api/bookings').send(valid());

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        statusCode: 500,
        message: 'Error interno. Probá de nuevo en unos minutos.',
      });
      expect(JSON.stringify(res.body)).not.toContain('secret-detail');
      expect(JSON.stringify(logged.mock.calls)).toContain('secret-detail');
    });
  });

  describe('POST /api/bookings/availability', () => {
    const check = (over: Record<string, unknown> = {}) => ({
      date: '2999-01-05',
      time: '10:00',
      professionalId: 'alex',
      serviceIds: ['corte'],
      ...over,
    });

    it('answers the check for a valid body', async () => {
      const res = await http().post('/api/bookings/availability').send(check());
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ available: true });
    });

    it.each([
      ['a date that is not YYYY-MM-DD', check({ date: '2999-1-5' }), ['date']],
      ['a time that is not HH:MM', check({ time: '10' }), ['time']],
      [
        '{"$ne": null} as the professional',
        check({ professionalId: { $ne: null } }),
        ['professionalId'],
      ],
      [
        'service ids that are not a list',
        check({ serviceIds: 'corte' }),
        ['serviceIds'],
      ],
      [
        'a malformed location id',
        check({ locationId: { $gt: '' } }),
        ['locationId'],
      ],
    ])('answers 400 for %s', async (_name, body, fields) => {
      const res = await http().post('/api/bookings/availability').send(body);
      expect(res.status).toBe(400);
      expect(res.body).toEqual(INVALID(fields));
    });

    it('answers 400 for a missing professional when the service needs one', async () => {
      const res = await http()
        .post('/api/bookings/availability')
        .send(check({ professionalId: undefined }));
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Profesional es requerido');
    });
  });

  describe('cancel by token', () => {
    const LONG = 'a'.repeat(129);

    it.each(['get', 'post'] as const)(
      '%s answers 400 to a token longer than 128 characters',
      async (method) => {
        const res = await http()[method](`/api/bookings/cancel/${LONG}`);
        expect(res.status).toBe(400);
        expect(res.body).toEqual(INVALID(['token']));
      },
    );

    it('keeps answering 404 to a short unknown token', async () => {
      await http().get('/api/bookings/cancel/not-a-token').expect(404);
      await http().post('/api/bookings/cancel/not-a-token').expect(404);
    });
  });
});
