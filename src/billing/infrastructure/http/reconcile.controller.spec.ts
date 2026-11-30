import { Server } from 'node:http';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { configureApp } from '../../../main';
import { ReconcileSubscriptionsUseCase } from '../../application/use-cases/reconcile-subscriptions.use-case';
import { ReconcileController } from './reconcile.controller';

describe('GET /api/billing/reconcile (spec 31)', () => {
  let app: NestExpressApplication;
  const run = jest.fn(() =>
    Promise.resolve({ checked: 2, changed: 1, failed: 0, errors: [] }),
  );
  let saved: string | undefined;

  beforeEach(async () => {
    saved = process.env.CRON_SECRET;
    run.mockClear();
    const moduleRef = await Test.createTestingModule({
      controllers: [ReconcileController],
      providers: [
        { provide: ReconcileSubscriptionsUseCase, useValue: { execute: run } },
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

  const get = () =>
    request(app.getHttpServer() as Server).get('/api/billing/reconcile');

  it('runs the check and answers its report with the secret of the job', async () => {
    process.env.CRON_SECRET = 'cron-secret-value';
    const res = await get().set('Authorization', 'Bearer cron-secret-value');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ checked: 2, changed: 1, failed: 0, errors: [] });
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

  it('never opens when no CRON_SECRET is configured, not even with an empty Bearer', async () => {
    delete process.env.CRON_SECRET;
    expect((await get().set('Authorization', 'Bearer x')).status).toBe(401);
    expect((await get()).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });
});
