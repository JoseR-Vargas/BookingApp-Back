import { ok } from '../../../shared/domain/result';
import { RunRemindersRoundUseCase } from '../../application/use-cases/run-reminders-round.use-case';
import {
  DEFAULT_REMINDERS_INTERVAL_MINUTES,
  RemindersScheduler,
  remindersIntervalMinutes,
  runsInProcessTimer,
} from './reminders-scheduler';

describe('RemindersScheduler', () => {
  let rounds: number;
  let scheduler: RemindersScheduler;
  let savedVercel: string | undefined;

  const build = (work: () => Promise<void> = () => Promise.resolve()) =>
    new RemindersScheduler({
      execute: async () => {
        rounds += 1;
        await work();
        return ok({
          skipped: null,
          tenants: 0,
          processed: 0,
          pending: 0,
          sent: 0,
          failed: 0,
        });
      },
    } as unknown as RunRemindersRoundUseCase);

  beforeEach(() => {
    rounds = 0;
    scheduler = build();
    savedVercel = process.env.VERCEL;
    delete process.env.VERCEL;
  });

  afterEach(() => {
    if (savedVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = savedVercel;
  });

  it('runs a round through the use case', async () => {
    await scheduler.round();

    expect(rounds).toBe(1);
  });

  it('never overlaps two rounds: the next one waits', async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let running = 0;
    let maxRunning = 0;
    scheduler = build(async () => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await gate;
      running -= 1;
    });

    const first = scheduler.round();
    const second = scheduler.round();
    await Promise.resolve();
    await Promise.resolve();

    expect(maxRunning).toBe(1);
    release();
    await Promise.all([first, second]);
    expect(maxRunning).toBe(1);
    expect(rounds).toBe(2);
  });

  it('logs a failed round and keeps the next one running', async () => {
    let fail = true;
    scheduler = build(() =>
      fail ? Promise.reject(new Error('db down')) : Promise.resolve(),
    );

    await expect(scheduler.round()).resolves.toBeUndefined();
    fail = false;
    await scheduler.round();

    expect(rounds).toBe(2);
  });

  it('reads the minutes between rounds from the environment', () => {
    expect(remindersIntervalMinutes({})).toBe(
      DEFAULT_REMINDERS_INTERVAL_MINUTES,
    );
    expect(remindersIntervalMinutes({ REMINDERS_INTERVAL_MINUTES: '15' })).toBe(
      15,
    );
    expect(
      remindersIntervalMinutes({ REMINDERS_INTERVAL_MINUTES: 'nope' }),
    ).toBe(DEFAULT_REMINDERS_INTERVAL_MINUTES);
    expect(remindersIntervalMinutes({ REMINDERS_INTERVAL_MINUTES: '0' })).toBe(
      DEFAULT_REMINDERS_INTERVAL_MINUTES,
    );
  });

  it('runs the timer everywhere except in serverless (spec 46)', () => {
    expect(runsInProcessTimer({})).toBe(true);
    expect(runsInProcessTimer({ VERCEL: '0' })).toBe(true);
    expect(runsInProcessTimer({ VERCEL: '1' })).toBe(false);
  });

  it('starts and stops the timer without leaving it behind', () => {
    const spy = jest.spyOn(global, 'setInterval');
    const clear = jest.spyOn(global, 'clearInterval');

    scheduler.onModuleInit();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][1]).toBe(5 * 60_000);

    scheduler.onModuleDestroy();
    expect(clear).toHaveBeenCalledTimes(1);

    spy.mockRestore();
    clear.mockRestore();
  });

  it('creates no timer in serverless (VERCEL=1)', () => {
    process.env.VERCEL = '1';
    const spy = jest.spyOn(global, 'setInterval');

    scheduler.onModuleInit();
    scheduler.onModuleDestroy();

    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
