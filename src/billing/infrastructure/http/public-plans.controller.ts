import { Controller, Get, Inject } from '@nestjs/common';
import {
  PLAN_PRICES,
  PlanPrices,
} from '../../application/ports/plan-prices.port';
import {
  PublicPlanCatalogEntry,
  publicPlanCatalog,
} from './subscription.presenter';

/**
 * The plans and what they cost, for the public site of the product (spec 29). It belongs to no
 * business (the tenant middleware exempts it) and reads no private data: it is the same catalog
 * the owner sees when hiring.
 */
@Controller('plans')
export class PublicPlansController {
  constructor(@Inject(PLAN_PRICES) private readonly prices: PlanPrices) {}

  @Get()
  list(): { plans: PublicPlanCatalogEntry[] } {
    return { plans: publicPlanCatalog(this.prices) };
  }
}
