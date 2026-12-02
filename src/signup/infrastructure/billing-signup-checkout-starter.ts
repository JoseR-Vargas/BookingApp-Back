import { Injectable, Logger } from '@nestjs/common';
import { StartCheckoutUseCase } from '../../billing/application/use-cases/start-checkout.use-case';
import { SignupCheckoutStarter } from '../application/ports/signup-checkout-starter.port';

/**
 * Asks billing for the payment page of the plan, with the free trial of the gateway. Whatever goes
 * wrong (the gateway is down, a test seller rejects the payer) only leaves a warning: the business
 * already exists and its owner chooses the plan from the panel.
 */
@Injectable()
export class BillingSignupCheckoutStarter implements SignupCheckoutStarter {
  private readonly logger = new Logger(BillingSignupCheckoutStarter.name);

  constructor(private readonly checkout: StartCheckoutUseCase) {}

  async start(input: {
    planId: string;
    email: string;
  }): Promise<string | null> {
    try {
      const started = await this.checkout.execute({
        planId: input.planId,
        payerEmail: input.email,
      });
      return started.ok ? started.value.checkoutUrl : null;
    } catch (error) {
      this.logger.warn(
        `The payment page of the new business could not be created: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }
}
