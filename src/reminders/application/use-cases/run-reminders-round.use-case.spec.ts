import { Clock } from '../../../shared/application/clock.port';
import { ok } from '../../../shared/domain/result';
import { AsyncLocalStorageTenantContext } from '../../../shared/infrastructure/tenancy/async-local-storage-tenant-context';
import { Tenant } from '../../../tenancy/domain/tenant';
import { InMemoryReminderRoundLock } from '../../infrastructure/lock/in-memory-reminder-round-lock';
import { RunRemindersRoundUseCase } from './run-reminders-round.use-case';
import { SendDueRemindersUseCase } from './send-due-reminders.use-case';

const tenant = (slug: string, over: Partial<Tenant> = {}): Tenant => ({
  id: `id-${slug}`,
  slug,
  name: slug,
  country: 'UY',
  status: 'active',
  isDefault: false,
  createdAt: new Date('2026-03-24T10:00:00Z'),
  trialEndsAt: null,
  bookingQuota: null,
  storageQuotaBytes: null,
  storageUsedBytes: 0,
  storageMeasuredAt: null,
  ...over,
});

/** A clock the test moves by hand. */
class ManualClock implements Clock {
  constructor(public current = new Date('2026-12-27T12:00:00Z')) {}
  now(): Date {
    return new Date(this.current);
  }
  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

describe('RunRemindersRoundUseCase (spec 46)', () => {
  const context = new AsyncLocalStorageTenantContext();
  let tenants: Tenant[];
  let seen: string[];
  let clock: ManualClock;
  let lock: InMemoryReminderRoundLock;
  /** What each business does when its reminders are sent. */
  let work: (slug: string) => Promise<void>;
  let result: { sent: number; failed: number };
  let logged: string[];
  const log = {
    done: (slug: string, sent: number, failed: number) =>
      void logged.push(`${slug}: ${sent} sent, ${failed} failed`),
    failed: (slug: string, message: string) =>
      void logged.push(`${slug} failed: ${message}`),
  };

  const build = (budgetMs = 8000) =>
    new RunRemindersRoundUseCase(
      { list: () => Promise.resolve(tenants) },
      context,
      {
        execute: async () => {
          const slug = context.current().slug;
          seen.push(slug);
          await work(slug);
          return ok({ skipped: null, ...result });
        },
      } as unknown as SendDueRemindersUseCase,
      lock,
      clock,
      { budgetMs, leaseMs: 60_000 },
      log,
    );

  beforeEach(() => {
    tenants = [tenant('sur'), tenant('norte'), tenant('este')];
    seen = [];
    clock = new ManualClock();
    lock = new InMemoryReminderRoundLock();
    work = () => Promise.resolve();
    result = { sent: 1, failed: 0 };
    logged = [];
  });

  it('walks every active business, each one inside its own scope', async () => {
    const inside: string[] = [];
    work = (slug) => {
      inside.push(`${slug}:${context.current().slug}`);
      return Promise.resolve();
    };

    const report = await build().execute();

    expect(report).toEqual(
      ok({
        skipped: null,
        tenants: 3,
        processed: 3,
        pending: 0,
        sent: 3,
        failed: 0,
      }),
    );
    expect(inside).toEqual(['sur:sur', 'norte:norte', 'este:este']);
  });

  it('leaves a suspended business alone', async () => {
    tenants = [tenant('sur'), tenant('norte', { status: 'suspended' })];

    const report = await build().execute();

    expect(seen).toEqual(['sur']);
    expect(report.ok && report.value.tenants).toBe(1);
  });

  it('adds up the sent and the failed reminders of every business', async () => {
    result = { sent: 2, failed: 1 };

    const report = await build().execute();

    expect(report.ok && report.value).toMatchObject({ sent: 6, failed: 3 });
  });

  it('starts no new business once the budget is spent and reports the pending ones', async () => {
    work = () => {
      clock.advance(5000);
      return Promise.resolve();
    };

    const report = await build(8000).execute();

    expect(seen).toEqual(['sur', 'norte']);
    expect(report.ok && report.value).toMatchObject({
      processed: 2,
      pending: 1,
    });
    expect(lock.cursorTenantId).toBe('id-este');
  });

  it('always processes at least one business, even with no budget', async () => {
    const report = await build(0).execute();

    expect(seen).toEqual(['sur']);
    expect(report.ok && report.value).toMatchObject({
      processed: 1,
      pending: 2,
    });
  });

  it('starts from the cursor and wraps around', async () => {
    lock.cursorTenantId = 'id-norte';

    await build().execute();

    expect(seen).toEqual(['norte', 'este', 'sur']);
    expect(lock.cursorTenantId).toBeNull();
  });

  it('starts from the first business when the cursor is no longer active', async () => {
    lock.cursorTenantId = 'id-gone';

    await build().execute();

    expect(seen).toEqual(['sur', 'norte', 'este']);
  });

  it('sends nothing and answers busy while another round holds the lock', async () => {
    await lock.acquire(clock.now(), 60_000);

    const report = await build().execute();

    expect(seen).toEqual([]);
    expect(report).toEqual(
      ok({
        skipped: 'busy',
        tenants: 0,
        processed: 0,
        pending: 0,
        sent: 0,
        failed: 0,
      }),
    );
  });

  it('never runs two rounds at the same time', async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    work = () => gate;
    const useCase = build();

    const first = useCase.execute();
    const second = await useCase.execute();
    release();
    await first;

    expect(second.ok && second.value.skipped).toBe('busy');
    expect(seen).toEqual(['sur', 'norte', 'este']);
  });

  it('frees the lock when the round ends, so the next one runs', async () => {
    await build().execute();
    seen = [];

    await build().execute();

    expect(seen).toEqual(['sur', 'norte', 'este']);
    expect(lock.lastRunAt).toEqual(clock.now());
  });

  it('keeps walking when one business fails', async () => {
    work = (slug) =>
      slug === 'sur'
        ? Promise.reject(new Error('smtp down'))
        : Promise.resolve();

    const report = await build().execute();

    expect(seen).toEqual(['sur', 'norte', 'este']);
    expect(report.ok && report.value).toMatchObject({
      processed: 3,
      sent: 2,
    });
    expect(logged).toEqual([
      'sur failed: smtp down',
      'norte: 1 sent, 0 failed',
      'este: 1 sent, 0 failed',
    ]);
  });

  it('frees the lock even when the directory fails', async () => {
    const useCase = new RunRemindersRoundUseCase(
      { list: () => Promise.reject(new Error('db down')) },
      context,
      {} as SendDueRemindersUseCase,
      lock,
      clock,
      { budgetMs: 8000, leaseMs: 60_000 },
      log,
    );

    await expect(useCase.execute()).rejects.toThrow('db down');
    expect(await lock.acquire(clock.now(), 60_000)).not.toBeNull();
  });
});
