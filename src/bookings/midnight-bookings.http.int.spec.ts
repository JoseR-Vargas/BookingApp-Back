// Spec 57 against the real application and the integration database: bookings of
// a business open around the clock that end the next day.
process.env.MONGO_URI = 'mongodb://localhost:27018/booking_midnight_int_test';
process.env.SIGNUP_RATE_LIMIT_MAX = '100';
process.env.PUBLIC_RATE_LIMIT_PER_MINUTE = '1000';
process.env.BUSINESS_TIMEZONE = 'America/Montevideo';
delete process.env.PAYMENT_GATEWAY;
delete process.env.GMAIL_USER;

import { getConnectionToken } from '@nestjs/mongoose';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Connection } from 'mongoose';
import * as request from 'supertest';
import { AppModule } from '../app.module';
import { configureApp } from '../main';
import { TenantService } from '../tenancy/application/tenant.service';

// A Saturday: the night runs into a Sunday and into another year.
const DATE = '2033-12-31';
const NEXT = '2034-01-01';
const ALL_DAY = Array.from(
  { length: 48 },
  (_, i) =>
    `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`,
);

describe('Bookings past midnight (integration)', () => {
  let app: NestExpressApplication;
  let connection: Connection;
  let as: { 'X-Tenant': string; Cookie: string };
  let professionalId: string;
  let packId: string;

  const http = () => request(app.getHttpServer());
  const createService = (body: object) =>
    http()
      .post('/api/admin/services')
      .set(as)
      .send({ professionals: [professionalId], ...body });

  const startsFor = async (date: string, serviceId = packId) => {
    const res = await http()
      .get('/api/availability')
      .query({ date, serviceIds: serviceId })
      .set('X-Tenant', as['X-Tenant'])
      .expect(200);
    return (res.body as { professionals: { slots: string[] }[] })
      .professionals[0].slots;
  };

  const book = (date: string, time: string) =>
    http()
      .post('/api/bookings')
      .set('X-Tenant', as['X-Tenant'])
      .send({
        client: { name: 'Juan', email: 'juan@example.com', phone: '12345678' },
        professional: { id: professionalId, name: 'Luis' },
        date,
        services: [{ id: packId }],
        time,
      });

  const stored = () =>
    connection.collection('bookings').find({}).sort({ _id: 1 }).toArray();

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
    // The unique indexes went with the database.
    await Promise.all(
      Object.values(connection.models).map((model) => model.createIndexes()),
    );
    await app.get(TenantService).create({ slug: 'viejo', name: 'Viejo' });

    const signup = await http()
      .post('/api/signup')
      .send({
        businessName: 'Van de fiesta',
        adminName: 'Ana',
        email: 'ana@example.com',
        password: 'a-long-password',
      })
      .expect(201);
    as = {
      'X-Tenant': (signup.body as { tenant: { slug: string } }).tenant.slug,
      Cookie: (signup.headers['set-cookie'] as unknown as string[])[0].split(
        ';',
      )[0],
    };
    const professional = await http()
      .post('/api/admin/professionals')
      .set(as)
      .send({ name: 'Luis', specialty: 'Chofer', experience: '' })
      .expect(201);
    professionalId = (professional.body as { id: string }).id;
    const day = { closed: false, blocks: ALL_DAY };
    await http()
      .put('/api/admin/schedule')
      .set(as)
      .send({
        weekly: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, day])),
      })
      .expect(200);
    packId = (
      (
        await createService({
          name: 'Paquete',
          price: 50000,
          duration: 340,
        }).expect(201)
      ).body as { id: string }
    ).id;
  }, 60000);

  beforeEach(() => connection.collection('bookings').deleteMany({}));

  afterAll(async () => {
    await connection.dropDatabase();
    await app.close();
  });

  const patch = (id: unknown, body: object) =>
    http()
      .patch(`/api/bookings/${String(id)}`)
      .set(as)
      .send(body);

  it('offers every start of the day, and no start that meets a booking of the next one', async () => {
    expect(await startsFor(DATE)).toEqual(ALL_DAY);
    await book(NEXT, '05:00').expect(201);
    expect((await startsFor(DATE)).at(-1)).toBe('23:00');
  });

  it('blocks the dawn of the next day, and keeps the blocks out of the API', async () => {
    const created = await book(DATE, '23:00').expect(201);
    expect(JSON.stringify(created.body)).not.toContain('blocks');
    const [booking] = await stored();
    expect(booking.slots).toHaveLength(12);
    expect((booking.slots as string[]).at(-1)).toBe('28:30');
    expect((booking.blocks as string[]).at(-1)).toBe(`${NEXT}T04:30`);

    const starts = await startsFor(NEXT);
    expect(starts).not.toContain('04:30');
    expect(starts[0]).toBe('05:00');
    await book(NEXT, '04:30').expect(400);
    const list = await http().get('/api/bookings').set(as).expect(200);
    expect(JSON.stringify(list.body)).not.toContain('blocks');
  });

  it('stores one of two bookings that meet at dawn and arrive together', async () => {
    for (let round = 0; round < 5; round++) {
      await connection.collection('bookings').deleteMany({});
      const answers = await Promise.all([
        book(DATE, '23:00'),
        book(NEXT, '01:00'),
      ]);
      expect(answers.map(({ status }) => status).sort()).toEqual([201, 400]);
      expect(await stored()).toHaveLength(1);
    }
  });

  it('respects a booking stored before the blocks existed', async () => {
    await book(NEXT, '01:00').expect(201);
    await connection
      .collection('bookings')
      .updateMany({}, { $unset: { blocks: '' } });
    await book(DATE, '23:00').expect(400);
    await book(DATE, '19:00').expect(201);
  });

  it('moves and cancels it, freeing the dawn, and ignores blocks sent by the client', async () => {
    await book(DATE, '23:00').expect(201);
    const [{ _id }] = await stored();
    await patch(_id, { time: '23:30' }).expect(200);
    await patch(_id, { notes: 'x', blocks: ['none'] }).expect((res) => {
      expect([200, 400]).toContain(res.status);
    });
    expect((await stored())[0].blocks).toContain(`${NEXT}T05:00`);

    await patch(_id, { time: '18:00' }).expect(200);
    expect((await startsFor(NEXT))[0]).toBe('00:00');
    await patch(_id, { time: '23:30' }).expect(200);
    await patch(_id, { status: 'cancelled' }).expect(200);
    await book(NEXT, '00:00').expect(201);
    await patch(_id, { status: 'confirmed' }).expect(400);
  });
});
