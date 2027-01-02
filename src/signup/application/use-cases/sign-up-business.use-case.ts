// ===== CASO DE USO: ALTA DE UN NEGOCIO =====
// Creates a business, its base, its first owner and the owner's session in one
// operation (spec 21). The business is created outside any scope (it has none
// yet); everything else runs inside the new business. If a step fails after
// the business exists, everything created for it is deleted.

import { Inject, Injectable } from '@nestjs/common';
import { AdminUser } from '../../../auth/domain/admin-user';
import { CLOCK, Clock } from '../../../shared/application/clock.port';
import {
  TENANT_SCOPE,
  TenantScope,
} from '../../../shared/application/tenant-context.port';
import { Result, err, ok } from '../../../shared/domain/result';
import {
  TENANT_ERASER,
  TenantEraser,
} from '../../../tenancy/application/ports/tenant-eraser.port';
import { TenantService } from '../../../tenancy/application/tenant.service';
import { DEFAULT_STORAGE_QUOTA_BYTES } from '../../../tenancy/domain/storage.rules';
import { newTrial } from '../../../tenancy/domain/trial.rules';
import { chooseSignupCountry } from '../../domain/signup-country.rules';
import { SignupDraft, validateSignup } from '../../domain/signup.rules';
import {
  SIGNUP_COUNTRIES,
  SignupCountries,
} from '../ports/signup-countries.port';
import {
  TRIAL_PLAN_STARTER,
  TrialPlanStarter,
} from '../ports/trial-plan-starter.port';
import {
  TRIAL_EMAIL_REGISTRY,
  TrialEmailRegistry,
} from '../ports/trial-email-registry.port';
import {
  VERIFICATION_POLICY,
  VerificationPolicy,
} from '../ports/verification-policy.port';
import {
  DisposableEmail,
  TrialEmailAlreadyUsed,
} from '../../domain/verification.errors';
import {
  canonicalEmail,
  isDisposableEmail,
} from '../../domain/trial-email.rules';
import {
  SIGNUP_CHECKOUT_STARTER,
  SignupCheckoutStarter,
} from '../ports/signup-checkout-starter.port';
import { isPlanId } from '../../../billing/domain/plans';
import { IssueEmailVerificationUseCase } from './issue-email-verification.use-case';
import { withCompensation } from '../with-compensation';
import { ProvisionBusinessUseCase } from './provision-business.use-case';

export interface SignUpCommand extends SignupDraft {
  userAgent?: string;
  /** The country of the business (spec 60); optional while only one is enabled. */
  country?: unknown;
  /** The paid plan the owner wants to try (spec 35); the plan Pro when it is absent or is not one. */
  planId?: unknown;
}

/** What a successful signup hands to the HTTP edge: the plain token goes in the cookie only. */
export interface SignUpOutcome {
  tenant: { slug: string; name: string };
  user: AdminUser;
  token: string;
  expiresAt: Date;
  /** Where the owner authorizes the card (spec 35); absent without a card or when the gateway failed. */
  checkoutUrl?: string;
}

@Injectable()
export class SignUpBusinessUseCase {
  constructor(
    private readonly tenants: TenantService,
    private readonly provision: ProvisionBusinessUseCase,
    @Inject(TENANT_SCOPE) private readonly scope: TenantScope,
    @Inject(TENANT_ERASER) private readonly eraser: TenantEraser,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(TRIAL_PLAN_STARTER) private readonly trialPlan: TrialPlanStarter,
    @Inject(VERIFICATION_POLICY) private readonly policy: VerificationPolicy,
    @Inject(TRIAL_EMAIL_REGISTRY) private readonly registry: TrialEmailRegistry,
    private readonly issueVerification: IssueEmailVerificationUseCase,
    @Inject(SIGNUP_CHECKOUT_STARTER)
    private readonly checkout: SignupCheckoutStarter,
    @Inject(SIGNUP_COUNTRIES) private readonly countries: SignupCountries,
  ) {}

  async execute(command: SignUpCommand): Promise<Result<SignUpOutcome>> {
    const valid = validateSignup(command);
    if (!valid.ok) return valid;
    const signup = valid.value;
    const country = chooseSignupCountry(
      command.country,
      this.countries.enabled(),
    );
    if (!country.ok) return country;

    // One trial per mailbox, and the owner confirms the email (spec 34). Off only in development and tests.
    const mode = this.policy.mode();
    const enforced = mode !== 'off';
    const withCard = mode === 'card';
    const canonical = canonicalEmail(signup.email);
    if (enforced) {
      if (isDisposableEmail(signup.email)) return err(new DisposableEmail());
      if (!(await this.registry.claim(canonical, signup.slug))) {
        return err(new TrialEmailAlreadyUsed());
      }
    }
    const giveBackTheMailbox = async (): Promise<void> => {
      if (enforced) await this.registry.release(canonical);
    };

    // With a card the gateway counts the trial: no dates here (spec 35).
    const trial = withCard ? undefined : newTrial(this.clock.now());
    // The mailbox goes back if creating the business fails, with an `Err` or with an exception.
    const created = await withCompensation(
      () =>
        this.tenants.create({
          slug: signup.slug,
          name: signup.businessName,
          country: country.value,
          trial,
          storageQuotaBytes: DEFAULT_STORAGE_QUOTA_BYTES,
          pendingEmailVerification: mode === 'email',
          requiresCard: withCard,
        }),
      giveBackTheMailbox,
    );
    if (!created.ok) return created;
    const tenant = created.value;

    // The plan the owner wants to try: a paid one that exists, or Pro.
    const chosenPlan =
      isPlanId(command.planId) && command.planId !== 'gratis'
        ? command.planId
        : 'pro';
    let checkoutUrl: string | null = null;
    return withCompensation(
      async () => {
        const opened = await this.scope.run(
          { id: tenant.id, slug: tenant.slug, isDefault: false },
          async () => {
            const provisioned = await this.provision.execute(
              signup,
              command.userAgent,
            );
            // Without a card the trial is the plan Pro until the trial ends (spec 33).
            if (provisioned.ok && trial) {
              await this.trialPlan.start(trial.trialEndsAt);
            }
            if (provisioned.ok && mode === 'email') {
              await this.issueVerification.execute({
                tenantSlug: tenant.slug,
                to: signup.email,
                adminName: signup.adminName,
                businessName: tenant.name,
              });
            }
            if (provisioned.ok && withCard) {
              checkoutUrl = await this.checkout.start({
                planId: chosenPlan,
                email: signup.email,
              });
            }
            return provisioned;
          },
        );
        if (!opened.ok) return opened;
        return ok({
          tenant: { slug: tenant.slug, name: tenant.name },
          user: opened.value.user,
          token: opened.value.token,
          expiresAt: opened.value.expiresAt,
          ...(checkoutUrl ? { checkoutUrl } : {}),
        });
      },
      async () => {
        await giveBackTheMailbox().catch(() => undefined);
        await this.eraser.erase(tenant.id);
      },
    );
  }
}
