import { Server } from 'node:http';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { configureApp } from '../../../main';
import { PLAN_PRICES } from '../../application/ports/plan-prices.port';
import { EnvPlanPrices } from '../config/env-plan-prices';
import { PublicPlansController } from './public-plans.controller';

describe('GET /api/plans (public)', () => {
  let app: NestExpressApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [PublicPlansController],
      providers: [
        {
          provide: PLAN_PRICES,
          useValue: new EnvPlanPrices({
            PLAN_PRICE_PRO: '390',
            PLAN_PRICE_NEGOCIO: '990',
          }),
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });
  afterEach(() => app.close());

  it('answers the plans with their price, with no credentials', async () => {
    const res = await request(app.getHttpServer() as Server).get('/api/plans');
    expect(res.status).toBe(200);
    const plans = (res.body as { plans: { id: string; price: unknown }[] })
      .plans;
    expect(res.headers['cache-control']).toBe(
      'public, max-age=60, s-maxage=300',
    );
    expect(plans.map((plan) => plan.id)).toEqual(['gratis', 'pro', 'negocio']);
    expect(plans.map((plan) => plan.price)).toEqual([
      null,
      { amount: 390, currency: 'UYU' },
      { amount: 990, currency: 'UYU' },
    ]);
  });
});
