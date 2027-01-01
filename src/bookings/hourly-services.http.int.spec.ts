// Spec 56 against the real application and the integration database: a service
// by the hour from the admin panel to the stored booking.
process.env.MONGO_URI = 'mongodb://localhost:27018/booking_hourly_int_test';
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

const DATE = '2999-01-09';

describe('Services by the hour (integration)', () => {
  let app: NestExpressApplication;
  let connection: Connection;
  let as: { 'X-Tenant': string; Cookie: string };
  let professionalId: string;
  let vanId: string;
  let packId: string;

  const http = () => request(app.getHttpServer());
  const van = {
    name: 'Van por horas',
    price: 10000,
    pricing: 'hourly',
    duration: 120,
    maxDuration: 480,
  };

  const createService = (body: object) =>
    http()
      .post('/api/admin/services')
      .set(as)
      .send({ professionals: [professionalId], ...body });

  const startsFor = async (duration?: number, serviceId = vanId) => {
    const res = await http()
      .get('/api/availability')
      .query({ date: DATE, serviceIds: serviceId, duration })
      .set('X-Tenant', as['X-Tenant'])
      .expect(200);
    return (res.body as { professionals: { slots: string[] }[] })
      .professionals[0].slots;
  };

  const book = (services: object[], time = '15:00') =>
    http()
      .post('/api/bookings')
      .set('X-Tenant', as['X-Tenant'])
      .send({
        client: { name: 'Juan', email: 'juan@example.com', phone: '12345678' },
        professional: { id: professionalId, name: 'Luis' },
        date: DATE,
        services,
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
    const day = { closed: false, open: '09:00', close: '18:00' };
    await http()
      .put('/api/admin/schedule')
      .set(as)
      .send({
        weekly: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, day])),
      })
      .expect(200);
    vanId = ((await createService(van).expect(201)).body as { id: string }).id;
    packId = (
      (
        await createService({
          name: 'Paquete',
          price: 50000,
          duration: 60,
        }).expect(201)
      ).body as { id: string }
    ).id;
  }, 60000);

  beforeEach(() => connection.collection('bookings').deleteMany({}));

  afterAll(async () => {
    await connection.dropDatabase();
    await app.close();
  });

  it('shows how each service is charged, a service stored before included', async () => {
    await connection
      .collection('services')
      .updateOne({ id: packId }, { $unset: { pricing: '', maxDuration: '' } });
    const res = await http()
      .get('/api/catalog')
      .set('X-Tenant', as['X-Tenant'])
      .expect(200);
    const { services } = res.body as { services: { id: string }[] };
    expect(services.find((s) => s.id === vanId)).toMatchObject(van);
    expect(services.find((s) => s.id === packId)).toMatchObject({
      price: 50000,
      duration: 60,
      pricing: 'fixed',
      maxDuration: null,
    });
  });

  it.each([
    [{ maxDuration: undefined }],
    [{ maxDuration: 90 }],
    [{ duration: 45 }],
  ])('refuses a service by the hour with %j', async (wrong) => {
    await createService({ ...van, name: 'Mala', ...wrong }).expect(400);
    expect(
      await connection.collection('services').countDocuments({ name: 'Mala' }),
    ).toBe(0);
  });

  it('offers only the starts where the chosen hours fit, each duration on its own', async () => {
    expect(await startsFor(120)).toContain('16:00');
    const three = await startsFor(180);
    expect(three).toContain('15:00');
    expect(three).not.toContain('15:30');
    expect(await startsFor()).toEqual(await startsFor(120));
  });

  it('books 3 hours, and a later booking shortens what is offered before it', async () => {
    await book([{ id: vanId, duration: 180, price: 1 }]).expect(201);
    const [booking] = await stored();
    expect(booking).toMatchObject({
      services: [{ id: vanId, price: 30000, duration: 180 }],
      totalPrice: 30000,
      slots: ['15:00', '15:30', '16:00', '16:30', '17:00', '17:30'],
    });
    expect(await startsFor(120)).toContain('13:00');
    expect(await startsFor(180)).not.toContain('13:00');
  });

  it.each([[90], [510], [130], [undefined]])(
    'refuses %p minutes and stores nothing',
    async (duration) => {
      await book([{ id: vanId, duration }]).expect(400);
      expect(await stored()).toEqual([]);
    },
  );

  it('refuses it with another service, and hours for a package', async () => {
    const mixed = await book([{ id: vanId, duration: 120 }, { id: packId }]);
    expect(mixed.status).toBe(400);
    expect((mixed.body as { message: string }).message).toContain(
      'Este servicio se reserva por horas: no se combina con otros servicios.',
    );
    await book([{ id: packId, duration: 60 }]).expect(400);
    await book([{ id: packId }]).expect(201);
  });

  it('refuses a duration that is not a number, also right after a good answer', async () => {
    await startsFor();
    await http()
      .get('/api/availability')
      .query({ date: DATE, serviceIds: vanId, duration: 'abc' })
      .set('X-Tenant', as['X-Tenant'])
      .expect(400);
  });

  it('keeps the hours of a booking that changes its date', async () => {
    const created = await book([{ id: vanId, duration: 180 }]).expect(201);
    const id = (created.body as { _id: string })._id;
    await http()
      .patch(`/api/bookings/${id}`)
      .set(as)
      .send({ date: '2999-01-10' })
      .expect(200);
    expect((await stored())[0]).toMatchObject({
      date: '2999-01-10',
      totalDuration: 180,
      totalPrice: 30000,
    });
  });
});
