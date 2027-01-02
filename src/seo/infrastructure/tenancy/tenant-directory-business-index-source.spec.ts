import {
  Tenant as ScopeTenant,
  TenantScope,
} from '../../../shared/application/tenant-context.port';
import { Result, err, ok } from '../../../shared/domain/result';
import { TenantAccessGate } from '../../../tenancy/application/ports/tenant-access-gate.port';
import { TenantDirectory } from '../../../tenancy/application/ports/tenant-directory.port';
import { GetTrialStatusUseCase } from '../../../tenancy/application/use-cases/get-trial-status.use-case';
import { Tenant } from '../../../tenancy/domain/tenant';
import { TenantNotFound } from '../../../tenancy/domain/tenant.errors';
import { TrialStatus } from '../../../tenancy/domain/trial.rules';
import { ServiceCounter } from '../../application/ports/service-counter.port';
import { TenantDirectoryBusinessIndexSource } from './tenant-directory-business-index-source';

const tenant = (slug: string, patch: Partial<Tenant> = {}): Tenant => ({
  id: `id-${slug}`,
  slug,
  name: slug,
  country: 'UY',
  status: 'active',
  isDefault: false,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  trialEndsAt: null,
  bookingQuota: null,
  storageQuotaBytes: null,
  storageUsedBytes: 0,
  storageMeasuredAt: null,
  ...patch,
});

const trialStatus = (blocked: boolean): TrialStatus => ({
  endsAt: null,
  daysLeft: null,
  bookingsMade: 0,
  bookingQuota: 10,
  blocked,
});

/** A scope that records the business in force, like AsyncLocalStorage does. */
class RecordingScope implements TenantScope {
  current: ScopeTenant | null = null;
  opened: ScopeTenant[] = [];
  run<T>(tenant: ScopeTenant, fn: () => T): T {
    this.opened.push(tenant);
    const previous = this.current;
    this.current = tenant;
    const result = fn();
    if (result instanceof Promise) {
      return result.finally(() => {
        this.current = previous;
      }) as unknown as T;
    }
    this.current = previous;
    return result;
  }
}

function build(options: {
  tenants: Tenant[];
  closed?: string[];
  trial?: Record<string, Result<TrialStatus | null>>;
  services?: Record<string, number>;
}) {
  const scope = new RecordingScope();
  const reads: string[] = [];
  const inScope = (what: string) => {
    reads.push(`${what}:${scope.current?.slug ?? 'none'}`);
    return scope.current?.slug ?? '';
  };
  const directory: TenantDirectory = {
    list: () => Promise.resolve(options.tenants),
  };
  const access: TenantAccessGate = {
    isOpen: (t) => {
      inScope('access');
      return Promise.resolve(!(options.closed ?? []).includes(t.slug));
    },
  };
  const trial = {
    execute: () => {
      const slug = inScope('trial');
      return Promise.resolve(options.trial?.[slug] ?? ok(null));
    },
  } as unknown as GetTrialStatusUseCase;
  const services: ServiceCounter = {
    countOffered: () => {
      const slug = inScope('services');
      return Promise.resolve(options.services?.[slug] ?? 1);
    },
  };
  const source = new TenantDirectoryBusinessIndexSource(
    directory,
    scope,
    access,
    trial,
    services,
  );
  return { source, scope, reads };
}

describe('TenantDirectoryBusinessIndexSource (spec 45)', () => {
  it('reads access, trial and catalog of each business inside its own scope', async () => {
    const { source, scope, reads } = build({
      tenants: [tenant('norte'), tenant('sur')],
      services: { norte: 3, sur: 0 },
    });

    const facts = await source.listFacts();

    expect(facts).toEqual([
      {
        slug: 'norte',
        active: true,
        isDefault: false,
        accessOpen: true,
        trialBlocked: false,
        serviceCount: 3,
      },
      {
        slug: 'sur',
        active: true,
        isDefault: false,
        accessOpen: true,
        trialBlocked: false,
        serviceCount: 0,
      },
    ]);
    expect(scope.opened).toEqual([
      { id: 'id-norte', slug: 'norte', isDefault: false },
      { id: 'id-sur', slug: 'sur', isDefault: false },
    ]);
    expect(reads).toEqual([
      'access:norte',
      'trial:norte',
      'services:norte',
      'access:sur',
      'trial:sur',
      'services:sur',
    ]);
  });

  it('reports a business blocked by its trial', async () => {
    const { source } = build({
      tenants: [tenant('tope')],
      trial: { tope: ok(trialStatus(true)) },
    });

    const [facts] = await source.listFacts();

    expect(facts.trialBlocked).toBe(true);
  });

  it('counts a trial that cannot be read as blocked (fails closed)', async () => {
    const { source } = build({
      tenants: [tenant('perdido')],
      trial: { perdido: err(new TenantNotFound()) },
    });

    const [facts] = await source.listFacts();

    expect(facts.trialBlocked).toBe(true);
  });

  it('reports a business the access gate keeps closed without reading more', async () => {
    const { source, reads } = build({
      tenants: [tenant('cerrado')],
      closed: ['cerrado'],
    });

    const [facts] = await source.listFacts();

    expect(facts.accessOpen).toBe(false);
    expect(reads).toEqual(['access:cerrado']);
  });

  it('opens no scope and reads nothing for a suspended or the default business', async () => {
    const { source, scope, reads } = build({
      tenants: [
        tenant('suspendido', { status: 'suspended' }),
        tenant('principal', { isDefault: true }),
      ],
    });

    const facts = await source.listFacts();

    expect(
      facts.map(({ slug, active, isDefault }) => [slug, active, isDefault]),
    ).toEqual([
      ['suspendido', false, false],
      ['principal', true, true],
    ]);
    expect(scope.opened).toEqual([]);
    expect(reads).toEqual([]);
  });
});
