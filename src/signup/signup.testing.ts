/**
 * Test-only wiring: the signup use case over in-memory adapters, with a fake
 * seeder, welcome and eraser, and the real account use cases.
 */
import { Clock } from '../shared/application/clock.port';
import { AdminSessionWriter } from '../auth/application/ports/admin-session.writer';
import { CreateAdminUserUseCase } from '../auth/application/use-cases/create-admin-user.use-case';
import { LoginAdminUseCase } from '../auth/application/use-cases/login-admin.use-case';
import { NodeSessionTokens } from '../auth/infrastructure/crypto/node-session-tokens';
import { InMemoryAdminSessionRepository } from '../auth/infrastructure/persistence/in-memory/in-memory-admin-session.repository';
import { InMemoryAdminUserRepository } from '../auth/infrastructure/persistence/in-memory/in-memory-admin-user.repository';
import { PasswordHasher } from '../auth/application/ports/password-hasher.port';
import { AsyncLocalStorageTenantContext } from '../shared/infrastructure/tenancy/async-local-storage-tenant-context';
import { TenantEraser } from '../tenancy/application/ports/tenant-eraser.port';
import {
  TenantReader,
  TenantWriter,
} from '../tenancy/application/ports/tenant.repository';
import { TenantService } from '../tenancy/application/tenant.service';
import { NewTenant, Tenant } from '../tenancy/domain/tenant';
import { SignupCheckoutStarter } from './application/ports/signup-checkout-starter.port';
import { SignupTrialMode } from './application/ports/verification-policy.port';
import { TrialPlanStarter } from './application/ports/trial-plan-starter.port';
import {
  EmailVerification,
  EmailVerificationStore,
} from './application/ports/email-verification-store.port';
import { TrialEmailRegistry } from './application/ports/trial-email-registry.port';
import {
  VerificationMailer,
  VerificationMessage,
} from './application/ports/verification-mailer.port';
import { IssueEmailVerificationUseCase } from './application/use-cases/issue-email-verification.use-case';
import { BusinessSeeder } from './application/ports/business-seeder.port';
import {
  WelcomeMessage,
  WelcomeNotifier,
} from './application/ports/welcome-notifier.port';
import { ProvisionBusinessUseCase } from './application/use-cases/provision-business.use-case';
import { SignUpBusinessUseCase } from './application/use-cases/sign-up-business.use-case';

export const NOW = new Date('2026-11-25T10:00:00Z');
export const clock: Clock = { now: () => NOW };

export class Tenants implements TenantReader, TenantWriter {
  rows: Tenant[] = [
    {
      id: 'default',
      slug: 'principal',
      name: 'Principal',
      status: 'active',
      isDefault: true,
      createdAt: NOW,
      trialEndsAt: null,
      bookingQuota: null,
      storageQuotaBytes: null,
      storageUsedBytes: 0,
      storageMeasuredAt: null,
    },
  ];
  findBySlug(slug: string) {
    return Promise.resolve(this.rows.find((t) => t.slug === slug) ?? null);
  }
  findDefault() {
    return Promise.resolve(this.rows.find((t) => t.isDefault) ?? null);
  }
  insert(tenant: NewTenant) {
    const saved = { ...tenant, id: `id-${this.rows.length}` };
    this.rows.push(saved);
    return Promise.resolve(saved);
  }
}

/** Fast stand-in for scrypt. */
const hasher: PasswordHasher = {
  hash: (plain) => Promise.resolve(`h:${plain}`),
  verify: (plain, hash) => Promise.resolve(hash === `h:${plain}`),
};

export class Welcome implements WelcomeNotifier {
  sent: { message: WelcomeMessage; businessId: string }[] = [];
  constructor(private readonly context: AsyncLocalStorageTenantContext) {}
  send(message: WelcomeMessage) {
    this.sent.push({ message, businessId: this.context.current().id });
    return Promise.resolve();
  }
}

/** The payment pages asked for by the signup, in memory. */
export class SignupCheckouts implements SignupCheckoutStarter {
  asked: { planId: string; email: string; businessId: string }[] = [];
  url: string | null = 'https://pay.example/checkout/1';
  constructor(private readonly context?: AsyncLocalStorageTenantContext) {}
  start(input: { planId: string; email: string }) {
    this.asked.push({ ...input, businessId: this.context?.current().id ?? '' });
    return Promise.resolve(this.url);
  }
}

/** The mailboxes that took a trial, in memory. */
export class TrialEmails implements TrialEmailRegistry {
  claimed = new Map<string, string>();
  claim(canonical: string, slug: string) {
    if (this.claimed.has(canonical)) return Promise.resolve(false);
    this.claimed.set(canonical, slug);
    return Promise.resolve(true);
  }
  release(canonical: string) {
    this.claimed.delete(canonical);
    return Promise.resolve();
  }
  has(canonical: string) {
    return Promise.resolve(this.claimed.has(canonical));
  }
}

/** The links of confirmation, in memory. */
export class Verifications implements EmailVerificationStore {
  rows: EmailVerification[] = [];
  save(verification: EmailVerification) {
    this.rows = this.rows.filter(
      (r) => r.tenantSlug !== verification.tenantSlug,
    );
    this.rows.push(verification);
    return Promise.resolve();
  }
  findByTokenHash(hash: string) {
    return Promise.resolve(this.rows.find((r) => r.tokenHash === hash) ?? null);
  }
  deleteFor(slug: string) {
    this.rows = this.rows.filter((r) => r.tenantSlug !== slug);
    return Promise.resolve();
  }
}

/** Remembers the emails of confirmation that would have been sent. */
export class VerificationMails implements VerificationMailer {
  sent: VerificationMessage[] = [];
  send(message: VerificationMessage) {
    this.sent.push(message);
    return Promise.resolve();
  }
}

/** Remembers which businesses had a plan started for their trial. */
export class TrialPlans implements TrialPlanStarter {
  started: { businessId: string; endsAt: Date }[] = [];
  restarted: { businessId: string; endsAt: Date }[] = [];
  failWith?: Error;
  constructor(private readonly context: AsyncLocalStorageTenantContext) {}
  start(endsAt: Date) {
    if (this.failWith) return Promise.reject(this.failWith);
    this.started.push({ businessId: this.context.current().id, endsAt });
    return Promise.resolve();
  }
  restart(endsAt: Date) {
    this.restarted.push({ businessId: this.context.current().id, endsAt });
    return Promise.resolve();
  }
}

export function buildSignup() {
  const tenants = new Tenants();
  const context = new AsyncLocalStorageTenantContext();
  const users = new InMemoryAdminUserRepository();
  const sessions = new InMemoryAdminSessionRepository();
  const erased: string[] = [];
  const eraser: TenantEraser = {
    erase: (id) => {
      erased.push(id);
      tenants.rows = tenants.rows.filter((t) => t.id !== id);
      return Promise.resolve();
    },
  };
  const seeded: string[] = [];
  const seeder: BusinessSeeder & { failWith?: Error } = {
    seedBase: () => {
      if (seeder.failWith) return Promise.reject(seeder.failWith);
      seeded.push(context.current().id);
      return Promise.resolve();
    },
  };
  const welcome = new Welcome(context);
  const trialPlans = new TrialPlans(context);
  const checkouts = new SignupCheckouts(context);
  const trialEmails = new TrialEmails();
  const verifications = new Verifications();
  const verificationMails = new VerificationMails();
  const policy: { current: SignupTrialMode; mode: () => SignupTrialMode } = {
    current: 'email',
    mode: () => policy.current,
  };
  const issue = new IssueEmailVerificationUseCase(
    verifications,
    verificationMails,
    new NodeSessionTokens(),
    clock,
  );
  const sessionWriter: { value: AdminSessionWriter } = { value: sessions };
  const createUser = new CreateAdminUserUseCase(users, hasher, clock);
  const login = new LoginAdminUseCase(
    users,
    users,
    { create: (s) => sessionWriter.value.create(s) } as AdminSessionWriter,
    hasher,
    new NodeSessionTokens(),
    clock,
  );
  const provision = new ProvisionBusinessUseCase(
    seeder,
    createUser,
    login,
    welcome,
  );
  const useCase = new SignUpBusinessUseCase(
    new TenantService(tenants, tenants, clock),
    provision,
    context,
    eraser,
    clock,
    trialPlans,
    policy,
    trialEmails,
    issue,
    checkouts,
  );
  return {
    tenants,
    users,
    sessions,
    sessionWriter,
    erased,
    seeded,
    seeder,
    welcome,
    trialPlans,
    trialEmails,
    verifications,
    verificationMails,
    policy,
    checkouts,
    issue,
    context,
    useCase,
  };
}
