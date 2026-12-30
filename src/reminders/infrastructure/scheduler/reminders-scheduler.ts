// ===== PROGRAMADOR DE RECORDATORIOS =====
// The round that sends the reminders runs inside the backend, every X minutes
// (spec 24). Since spec 46 the round itself lives in `RunRemindersRoundUseCase`
// and in serverless (Vercel) it is triggered over HTTP by a scheduled job: the
// timer only runs where the process stays alive (local development, e2e).

import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { RunRemindersRoundUseCase } from '../../application/use-cases/run-reminders-round.use-case';

/** How many minutes between rounds when the environment does not say. */
export const DEFAULT_REMINDERS_INTERVAL_MINUTES = 5;

/** The minutes between rounds, from the environment. */
export const remindersIntervalMinutes = (
  env: NodeJS.ProcessEnv = process.env,
): number => {
  const raw = Number(env.REMINDERS_INTERVAL_MINUTES);
  // A fraction is allowed (0.05 = three seconds): the e2e waits for a round.
  return Number.isFinite(raw) && raw > 0
    ? raw
    : DEFAULT_REMINDERS_INTERVAL_MINUTES;
};

/** Whether the timer runs here: never in serverless, where the process does not stay alive. */
export const runsInProcessTimer = (
  env: NodeJS.ProcessEnv = process.env,
): boolean => env.VERCEL !== '1';

@Injectable()
export class RemindersScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RemindersScheduler.name);

  private timer: ReturnType<typeof setInterval> | null = null;
  /** The rounds run one after the other: the next waits for the one in progress. */
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly runRound: RunRemindersRoundUseCase) {}

  onModuleInit(): void {
    if (!runsInProcessTimer()) {
      this.logger.log(
        'The reminders are triggered over HTTP (GET /api/reminders/run)',
      );
      return;
    }
    const minutes = remindersIntervalMinutes();
    this.timer = setInterval(() => this.enqueue(), minutes * 60_000);
    // The timer must not keep the process alive.
    this.timer.unref?.();
    this.logger.log(`The reminders will be checked every ${minutes} minutes`);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Queues a round; the next one waits for the one in progress. */
  private enqueue(): void {
    void this.round();
  }

  /**
   * A round, queued: the next one waits for this one to finish, so two
   * rounds of this process never run at the same time (the lock of the use
   * case covers the other instances).
   */
  round(): Promise<void> {
    const next = this.chain
      .then(async () => {
        await this.runRound.execute();
      })
      .catch((error) => {
        this.logger.error(
          `The round of the reminders failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
    this.chain = next;
    return next;
  }
}
