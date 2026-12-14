import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AdminAuthGuard } from '../../../auth/admin-auth.guard';
import type { AdminRequest } from '../../../auth/infrastructure/http/admin-actor';
import { Roles } from '../../../auth/infrastructure/http/roles.decorator';
import { respond } from '../../../shared/infrastructure/http/respond';
import {
  PLAN_PRICES,
  PlanPrices,
} from '../../application/ports/plan-prices.port';
import { CancelSubscriptionUseCase } from '../../application/use-cases/cancel-subscription.use-case';
import { GetSubscriptionStatusUseCase } from '../../application/use-cases/get-subscription-status.use-case';
import { ConfirmCheckoutUseCase } from '../../application/use-cases/confirm-checkout.use-case';
import { ResumeSubscriptionUseCase } from '../../application/use-cases/resume-subscription.use-case';
import { StartCheckoutUseCase } from '../../application/use-cases/start-checkout.use-case';
import {
  PublicPlan,
  PublicPlanCatalogEntry,
  publicPlanCatalog,
  toPublicPlan,
} from './subscription.presenter';

/** The plans and the plan of the business (null: no subscription). */
export interface SubscriptionState {
  plans: PublicPlanCatalogEntry[];
  subscription: PublicPlan | null;
}

/**
 * The plan of the business (spec 23). Owner only, like every other route of
 * the plan: reading it, contracting, canceling and resuming.
 */
@Controller('admin/subscription')
@UseGuards(AdminAuthGuard)
@Roles('owner')
export class SubscriptionController {
  constructor(
    private readonly status: GetSubscriptionStatusUseCase,
    private readonly checkout: StartCheckoutUseCase,
    private readonly cancelSubscription: CancelSubscriptionUseCase,
    private readonly resumeSubscription: ResumeSubscriptionUseCase,
    private readonly confirmCheckout: ConfirmCheckoutUseCase,
    @Inject(PLAN_PRICES) private readonly prices: PlanPrices,
  ) {}

  @Get()
  get(): Promise<SubscriptionState> {
    return this.state();
  }

  @Post('checkout')
  @HttpCode(200)
  async startCheckout(
    @Body() body: { planId?: unknown } | undefined,
    @Req() request: AdminRequest,
  ): Promise<{ checkoutUrl: string }> {
    // The gateway asks for the email of whoever pays: the account of the owner in this session.
    const actor = request.adminActor;
    const { checkoutUrl } = respond(
      await this.checkout.execute({
        planId: body?.planId,
        payerEmail: actor?.kind === 'session' ? actor.user.email : undefined,
      }),
    );
    return { checkoutUrl };
  }

  /**
   * The owner comes back from the payment page with the id of its subscription (spec 35): the gateway is
   * asked directly instead of waiting for its notice.
   */
  @Post('confirm')
  @HttpCode(200)
  async confirm(
    @Body() body: { preapprovalId?: unknown } | undefined,
  ): Promise<SubscriptionState & { confirmed: boolean }> {
    const { confirmed } = respond(
      await this.confirmCheckout.execute(body?.preapprovalId),
    );
    return { confirmed, ...(await this.state()) };
  }

  @Post('cancel')
  @HttpCode(200)
  async cancel(): Promise<SubscriptionState> {
    respond(await this.cancelSubscription.execute());
    return this.state();
  }

  @Post('resume')
  @HttpCode(200)
  async resume(): Promise<SubscriptionState> {
    respond(await this.resumeSubscription.execute());
    return this.state();
  }

  private async state(): Promise<SubscriptionState> {
    const plan = respond(await this.status.execute());
    return {
      plans: publicPlanCatalog(this.prices),
      subscription: plan ? toPublicPlan(plan) : null,
    };
  }
}
