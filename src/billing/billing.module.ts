// ===== MÓDULO DE PLANES Y COBRO =====
// Composition root of billing (spec 23): the only place where its ports are
// bound to adapters. The payment gateway is chosen by `PAYMENT_GATEWAY`; an
// unknown value makes the application fail at startup.
import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CLOCK } from '../shared/application/clock.port';
import { PLAN_GATE } from '../shared/application/plan-gate.port';
import { SystemClock } from '../shared/infrastructure/system.clock';
import { TenancyModule } from '../tenancy/tenancy.module';
import { PAYMENT_EVENT_LOG } from './application/ports/payment-event-log.port';
import { EmailModule } from '../email/email.module';
import { PAYMENT_FAILURE_NOTIFIER } from './application/ports/payment-failure-notifier.port';
import { EmailPaymentFailureNotifier } from './infrastructure/notification/email-payment-failure-notifier';
import { TENANT_ACCESS_GATE } from '../tenancy/application/ports/tenant-access-gate.port';
import { SubscriptionTenantAccessGate } from './infrastructure/subscription-tenant-access-gate';
import { PaymentsModule } from '../payments/payments.module';
import { CHECKOUT_RETURN } from './application/ports/checkout-return.port';
import { PLAN_PRICES } from './application/ports/plan-prices.port';
import { EnvCheckoutReturn } from './infrastructure/config/env-checkout-return';
import { createPlanPrices } from './infrastructure/config/env-plan-prices';
import { PLAN_USAGE_READER } from './application/ports/plan-usage.reader';
import { SUBSCRIPTION_DIRECTORY } from './application/ports/subscription-directory.port';
import { SUBSCRIPTION_ADMINISTRATOR } from './application/ports/subscription-administrator.port';
import {
  SUBSCRIPTION_READER,
  SUBSCRIPTION_WRITER,
} from './application/ports/subscription.repository';
import { ApplyPaymentEventUseCase } from './application/use-cases/apply-payment-event.use-case';
import { CancelSubscriptionUseCase } from './application/use-cases/cancel-subscription.use-case';
import { CheckPlanLimitUseCase } from './application/use-cases/check-plan-limit.use-case';
import { GetSubscriptionStatusUseCase } from './application/use-cases/get-subscription-status.use-case';
import { HandlePaymentWebhookUseCase } from './application/use-cases/handle-payment-webhook.use-case';
import { ResumeSubscriptionUseCase } from './application/use-cases/resume-subscription.use-case';
import { StartCheckoutUseCase } from './application/use-cases/start-checkout.use-case';
import { fakeCheckoutControllers } from './infrastructure/http/fake-checkout.registration';
import { ReconcileController } from './infrastructure/http/reconcile.controller';
import { CronSecretGuard } from '../shared/infrastructure/http/cron-secret.guard';
import { ReconcileSubscriptionsUseCase } from './application/use-cases/reconcile-subscriptions.use-case';
import { ConfirmCheckoutUseCase } from './application/use-cases/confirm-checkout.use-case';
import { RestartTrialPlanUseCase } from './application/use-cases/restart-trial-plan.use-case';
import { StartTrialPlanUseCase } from './application/use-cases/start-trial-plan.use-case';
import { ApplyGatewayEventUseCase } from './application/use-cases/apply-gateway-event.use-case';
import { PublicPlansController } from './infrastructure/http/public-plans.controller';
import { PaymentWebhookController } from './infrastructure/http/payment-webhook.controller';
import { SubscriptionController } from './infrastructure/http/subscription.controller';
import { MongoPaymentEventLog } from './infrastructure/persistence/mongo/mongo-payment-event.log';
import { MongoPlanUsageReader } from './infrastructure/persistence/mongo/mongo-plan-usage.reader';
import { MongoSubscriptionRepository } from './infrastructure/persistence/mongo/mongo-subscription.repository';
import { MongoSubscriptionDirectory } from './infrastructure/persistence/mongo/mongo-subscription-directory';
import { MongoSubscriptionAdministrator } from './infrastructure/persistence/mongo/mongo-subscription-administrator';
import {
  PaymentEventRecord,
  PaymentEventSchema,
} from './infrastructure/persistence/mongo/payment-event.entity';
import {
  SubscriptionRecord,
  SubscriptionSchema,
} from './infrastructure/persistence/mongo/subscription.entity';
import { SubscriptionPlanGate } from './infrastructure/subscription-plan-gate';

/**
 * Global: the tenancy asks it, at the door of every request, whether the public side of a business
 * answers (spec 32) and cannot import it (billing imports the tenancy).
 */
@Global()
@Module({
  imports: [
    // The business of the request, its scope and the tenant service.
    TenancyModule,
    // The payment gateway (spec 29): its own module, reusable outside billing.
    PaymentsModule,
    // The mailer and the public URL: the owners are told when a charge fails (spec 31).
    EmailModule,
    MongooseModule.forFeature([
      { name: SubscriptionRecord.name, schema: SubscriptionSchema },
      { name: PaymentEventRecord.name, schema: PaymentEventSchema },
    ]),
  ],
  controllers: [
    SubscriptionController,
    PublicPlansController,
    ReconcileController,
    PaymentWebhookController,
    // The simulated checkout exists only with the fake gateway outside production (spec 41).
    ...fakeCheckoutControllers(process.env),
  ],
  providers: [
    MongoSubscriptionRepository,
    { provide: SUBSCRIPTION_READER, useExisting: MongoSubscriptionRepository },
    { provide: SUBSCRIPTION_WRITER, useExisting: MongoSubscriptionRepository },
    { provide: PAYMENT_EVENT_LOG, useClass: MongoPaymentEventLog },
    { provide: PLAN_USAGE_READER, useClass: MongoPlanUsageReader },
    // The owner of the system reads every subscription and changes one by
    // hand (spec 25).
    { provide: SUBSCRIPTION_DIRECTORY, useClass: MongoSubscriptionDirectory },
    {
      provide: SUBSCRIPTION_ADMINISTRATOR,
      useClass: MongoSubscriptionAdministrator,
    },
    // What the plans cost (a missing price throws at startup with a real gateway) and where the
    // payer comes back to.
    {
      provide: PAYMENT_FAILURE_NOTIFIER,
      useClass: EmailPaymentFailureNotifier,
    },
    { provide: TENANT_ACCESS_GATE, useClass: SubscriptionTenantAccessGate },
    { provide: PLAN_PRICES, useFactory: () => createPlanPrices(process.env) },
    {
      provide: CHECKOUT_RETURN,
      useFactory: () => new EnvCheckoutReturn(process.env),
    },
    { provide: CLOCK, useClass: SystemClock },
    { provide: PLAN_GATE, useClass: SubscriptionPlanGate },
    GetSubscriptionStatusUseCase,
    StartCheckoutUseCase,
    CancelSubscriptionUseCase,
    ResumeSubscriptionUseCase,
    CheckPlanLimitUseCase,
    ApplyPaymentEventUseCase,
    ApplyGatewayEventUseCase,
    StartTrialPlanUseCase,
    RestartTrialPlanUseCase,
    ConfirmCheckoutUseCase,
    HandlePaymentWebhookUseCase,
    ReconcileSubscriptionsUseCase,
    CronSecretGuard,
    SubscriptionPlanGate,
  ],
  exports: [
    PLAN_GATE,
    TENANT_ACCESS_GATE,
    // A new business starts its trial as the plan Pro (spec 33).
    StartTrialPlanUseCase,
    RestartTrialPlanUseCase,
    // The signup asks for the payment page of the plan with the free trial (spec 35).
    StartCheckoutUseCase,
    GetSubscriptionStatusUseCase,
    SUBSCRIPTION_DIRECTORY,
    SUBSCRIPTION_ADMINISTRATOR,
  ],
})
export class BillingModule {}
