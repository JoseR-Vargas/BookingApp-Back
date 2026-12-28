// The round of the reminders over HTTP against the real application and the
// integration database (spec 46): no business header, only the secret of the
// scheduled job, and never two rounds at the same time.
process.env.MONGO_URI =
  'mongodb://localhost:27018/booking_reminders_run_int_test';
process.env.CRON_SECRET = 'reminders-run-int-secret';

import { NestExpressApplication } from '@nestjs/platform-express';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Connection } from 'mongoose';
import * as request from 'supertest';
import { AppModule } from '../app.module';
import { configureApp } from '../main';
import { RemindersRoundReport } from './application/use-cases/run-reminders-round.use-case';
import { REMINDER_ROUNDS_COLLECTION } from './infrastructure/lock/mongo-reminder-round-lock';

const RUN = '/api/reminders/run';
const AUTH = 'Bearer reminders-run-int-secret';

describe('GET /api/reminders/run (integration)', () => {
  let app: NestExpressApplication;
  let connection: Connection;
  const http = () => request(app.getHttpServer());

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
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await app.close();
  });

  beforeEach(async () => {
    await connection.collection(REMINDER_ROUNDS_COLLECTION).deleteMany({});
  });

  it('answers the report of the round without a business header', async () => {
    const res = await http().get(RUN).set('Authorization', AUTH).expect(200);

    const body = res.body as RemindersRoundReport;
    expect(body.skipped).toBeNull();
    expect(body.processed).toBe(body.tenants);
    expect(body).toMatchObject({ pending: 0, sent: 0, failed: 0 });
  });

  it('answers 401 without the secret', async () => {
    await http().get(RUN).expect(401);
  });

  it('sends nothing and answers busy while another round holds the lock', async () => {
    // Another instance is in the middle of its round: its lease lasts one more minute.
    await connection.collection(REMINDER_ROUNDS_COLLECTION).insertOne({
      _id: 'global' as never,
      lockedUntil: new Date(Date.now() + 60_000),
      owner: 'another-instance',
      cursorTenantId: null,
      lastRunAt: null,
    });

    const res = await http().get(RUN).set('Authorization', AUTH).expect(200);

    expect(res.body).toEqual({
      skipped: 'busy',
      tenants: 0,
      processed: 0,
      pending: 0,
      sent: 0,
      failed: 0,
    });
  });

  it('frees the lock: a later round runs', async () => {
    await http().get(RUN).set('Authorization', AUTH).expect(200);

    const res = await http().get(RUN).set('Authorization', AUTH).expect(200);

    expect((res.body as RemindersRoundReport).skipped).toBeNull();
  });
});
