import { Controller, Get, Header, Inject } from '@nestjs/common';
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

  // The prices change rarely: the browser keeps them a minute and the edge five, so the site and the
  // plan tab do not wait for the backend every time.
  @Get()
  @Header('Cache-Control', 'public, max-age=60, s-maxage=300')
  list(): { plans: PublicPlanCatalogEntry[] } {
    return { plans: publicPlanCatalog(this.prices) };
  }
}
