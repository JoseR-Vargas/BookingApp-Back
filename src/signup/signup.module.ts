// ===== MÓDULO DE ALTA DE NEGOCIOS =====
// Composition root of the signup (spec 21): the only place where its ports
// are bound to adapters.

import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CLOCK } from '../shared/application/clock.port';
import { SystemClock } from '../shared/infrastructure/system.clock';
import { CatalogModule } from '../catalog/catalog.module';
import { EmailModule } from '../email/email.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import {
  RateLimitStoreModule,
  mongoRateLimiterProvider,
} from '../shared/infrastructure/rate-limit/rate-limit-store.module';
import { EMAIL_VERIFICATION_STORE } from './application/ports/email-verification-store.port';
import { TRIAL_EMAIL_REGISTRY } from './application/ports/trial-email-registry.port';
import { VERIFICATION_MAILER } from './application/ports/verification-mailer.port';
import { VERIFICATION_POLICY } from './application/ports/verification-policy.port';
import { IssueEmailVerificationUseCase } from './application/use-cases/issue-email-verification.use-case';
import {
  RESEND_LIMITER,
  ResendVerificationUseCase,
} from './application/use-cases/resend-verification.use-case';
import { VerifyEmailUseCase } from './application/use-cases/verify-email.use-case';
import { SIGNUP_CHECKOUT_STARTER } from './application/ports/signup-checkout-starter.port';
import { BillingSignupCheckoutStarter } from './infrastructure/billing-signup-checkout-starter';
import { SIGNUP_COUNTRIES } from './application/ports/signup-countries.port';
import { EnvSignupCountries } from './infrastructure/env-signup-countries';
import { SignupCountriesController } from './infrastructure/http/signup-countries.controller';
import { EnvVerificationPolicy } from './infrastructure/env-verification-policy';
import { ResendVerificationController } from './infrastructure/http/resend-verification.controller';
import { VerifyEmailController } from './infrastructure/http/verify-email.controller';
import { EmailVerificationMailer } from './infrastructure/mail/email-verification-mailer';
import {
  MongoEmailVerificationStore,
  MongoTrialEmailRegistry,
} from './infrastructure/persistence/mongo/mongo-signup.repositories';
import {
  EmailVerificationRecord,
  EmailVerificationSchema,
  TrialEmailRecord,
  TrialEmailSchema,
} from './infrastructure/persistence/mongo/signup.entities';
import { BUSINESS_SEEDER } from './application/ports/business-seeder.port';
import { SIGNUP_RATE_LIMITER } from './application/ports/signup-rate-limiter.port';
import { TRIAL_PLAN_STARTER } from './application/ports/trial-plan-starter.port';
import { BillingTrialPlanStarter } from './infrastructure/billing-trial-plan-starter';
import { WELCOME_NOTIFIER } from './application/ports/welcome-notifier.port';
import { ConfirmBusinessEmailUseCase } from './application/use-cases/confirm-business-email.use-case';
import { PrepareBusinessUseCase } from './application/use-cases/prepare-business.use-case';
import { ProvisionBusinessUseCase } from './application/use-cases/provision-business.use-case';
import { SignUpBusinessUseCase } from './application/use-cases/sign-up-business.use-case';
import { CatalogBusinessSeeder } from './infrastructure/catalog-business-seeder';
import { EmailWelcomeNotifier } from './infrastructure/email-welcome-notifier';
import { SignupController } from './infrastructure/http/signup.controller';
import { DEFAULT_SIGNUP_LIMIT } from './infrastructure/rate-limit/in-memory-signup-rate-limiter';
import { ADMIN_INVITATION_STORE } from './application/ports/admin-invitation-store.port';
import { INVITATION_MAILER } from './application/ports/invitation-mailer.port';
import { AcceptInvitationUseCase } from './application/use-cases/accept-invitation.use-case';
import { ClaimInvitationUseCase } from './application/use-cases/claim-invitation.use-case';
import { ClaimTrialEmailUseCase } from './application/use-cases/claim-trial-email.use-case';
import { GetInvitationStatusUseCase } from './application/use-cases/get-invitation-status.use-case';
import { InviteBusinessUseCase } from './application/use-cases/invite-business.use-case';
import { IssueInvitationUseCase } from './application/use-cases/issue-invitation.use-case';
import { ResendInvitationUseCase } from './application/use-cases/resend-invitation.use-case';
import { SetUpInvitedBusinessUseCase } from './application/use-cases/set-up-invited-business.use-case';
import { AcceptInvitationController } from './infrastructure/http/accept-invitation.controller';
import { EmailInvitationMailer } from './infrastructure/mail/email-invitation-mailer';
import {
  AdminInvitationRecord,
  AdminInvitationSchema,
} from './infrastructure/persistence/mongo/admin-invitation.entity';
import { MongoAdminInvitationStore } from './infrastructure/persistence/mongo/mongo-admin-invitation.store';

/** `SIGNUP_RATE_LIMIT_MAX` overrides the 5 signups per hour per IP (tests, staging). */
const signupLimit = () => {
  const max = Number(process.env.SIGNUP_RATE_LIMIT_MAX);
  return {
    ...DEFAULT_SIGNUP_LIMIT,
    max: Number.isInteger(max) && max > 0 ? max : DEFAULT_SIGNUP_LIMIT.max,
  };
};

@Module({
  // AuthModule is global: CreateAdminUserUseCase and LoginAdminUseCase come from it.
  // CatalogModule is imported so its seeder exists when the module reference looks it up.
  imports: [
    TenancyModule,
    EmailModule,
    CatalogModule,
    // The signups and the "send it again" count in MongoDB (spec 41).
    RateLimitStoreModule,
    MongooseModule.forFeature([
      { name: TrialEmailRecord.name, schema: TrialEmailSchema },
      { name: EmailVerificationRecord.name, schema: EmailVerificationSchema },
      // The invitations of the admins of the businesses the owner creates (spec 51).
      { name: AdminInvitationRecord.name, schema: AdminInvitationSchema },
    ]),
  ],
  controllers: [
    SignupController,
    SignupCountriesController,
    VerifyEmailController,
    ResendVerificationController,
    AcceptInvitationController,
  ],
  providers: [
    { provide: CLOCK, useClass: SystemClock },
    { provide: BUSINESS_SEEDER, useClass: CatalogBusinessSeeder },
    { provide: WELCOME_NOTIFIER, useClass: EmailWelcomeNotifier },
    // The trial is the plan Pro (spec 33). BillingModule is global.
    { provide: TRIAL_PLAN_STARTER, useClass: BillingTrialPlanStarter },
    mongoRateLimiterProvider(SIGNUP_RATE_LIMITER, () => ({
      scope: 'signup',
      ...signupLimit(),
    })),
    MongoTrialEmailRegistry,
    MongoEmailVerificationStore,
    { provide: TRIAL_EMAIL_REGISTRY, useExisting: MongoTrialEmailRegistry },
    {
      provide: EMAIL_VERIFICATION_STORE,
      useExisting: MongoEmailVerificationStore,
    },
    { provide: VERIFICATION_MAILER, useClass: EmailVerificationMailer },
    { provide: VERIFICATION_POLICY, useClass: EnvVerificationPolicy },
    {
      provide: SIGNUP_COUNTRIES,
      useFactory: () => new EnvSignupCountries(process.env),
    },
    {
      provide: SIGNUP_CHECKOUT_STARTER,
      useClass: BillingSignupCheckoutStarter,
    },
    mongoRateLimiterProvider(RESEND_LIMITER, () => ({
      scope: 'signup-resend',
      max: 3,
      windowMs: 60 * 60 * 1000,
    })),
    PrepareBusinessUseCase,
    ProvisionBusinessUseCase,
    SignUpBusinessUseCase,
    ConfirmBusinessEmailUseCase,
    IssueEmailVerificationUseCase,
    VerifyEmailUseCase,
    ResendVerificationUseCase,
    // The businesses the owner of the system adds (spec 51).
    { provide: ADMIN_INVITATION_STORE, useClass: MongoAdminInvitationStore },
    { provide: INVITATION_MAILER, useClass: EmailInvitationMailer },
    ClaimTrialEmailUseCase,
    IssueInvitationUseCase,
    SetUpInvitedBusinessUseCase,
    InviteBusinessUseCase,
    ClaimInvitationUseCase,
    AcceptInvitationUseCase,
    ResendInvitationUseCase,
    GetInvitationStatusUseCase,
  ],
  // The panel of the owner of the system adds businesses through them (spec 51).
  exports: [
    InviteBusinessUseCase,
    ResendInvitationUseCase,
    GetInvitationStatusUseCase,
  ],
})
export class SignupModule {}
