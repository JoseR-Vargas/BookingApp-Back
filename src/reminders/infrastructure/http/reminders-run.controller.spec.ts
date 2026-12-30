import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { configureApp } from '../../../main';
import { ok } from '../../../shared/domain/result';
import { RunRemindersRoundUseCase } from '../../application/use-cases/run-reminders-round.use-case';
import { RemindersRunController } from './reminders-run.controller';

const REPORT = {
  skipped: null,
  tenants: 3,
  processed: 2,
  pending: 1,
  sent: 4,
  failed: 0,
};

describe('GET /api/reminders/run (spec 46)', () => {
  let app: NestExpressApplication;
  const run = jest.fn(() => Promise.resolve(ok(REPORT)));
  let saved: string | undefined;

  beforeEach(async () => {
    saved = process.env.CRON_SECRET;
    run.mockClear();
    const moduleRef = await Test.createTestingModule({
      controllers: [RemindersRunController],
      providers: [
        { provide: RunRemindersRoundUseCase, useValue: { execute: run } },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });
  afterEach(async () => {
    if (saved === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = saved;
    await app.close();
  });

  const get = () => request(app.getHttpServer()).get('/api/reminders/run');

  it('runs a round and answers its report with the secret of the job', async () => {
    process.env.CRON_SECRET = 'cron-secret-value';
    const res = await get().set('Authorization', 'Bearer cron-secret-value');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(REPORT);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['no header', undefined],
    ['another secret', 'Bearer nope'],
    ['no Bearer scheme', 'cron-secret-value'],
  ])('answers 401 and runs nothing with %s', async (_name, header) => {
    process.env.CRON_SECRET = 'cron-secret-value';
    const req = get();
    if (header) req.set('Authorization', header);
    expect((await req).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });

  it('never opens when no CRON_SECRET is configured', async () => {
    delete process.env.CRON_SECRET;
    expect((await get().set('Authorization', 'Bearer x')).status).toBe(401);
    expect((await get()).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });
});
