// ===== REGISTRO DE LA RONDA =====
// What each round says about each business (spec 24, spec 46), in the logs of
// the platform (Vercel keeps them per invocation).

import { Injectable, Logger } from '@nestjs/common';
import { RemindersRoundLog } from '../../application/ports/reminder-round-lock.port';

@Injectable()
export class NestRemindersRoundLog implements RemindersRoundLog {
  private readonly logger = new Logger('RemindersRound');

  done(
    slug: string,
    sent: number,
    failed: number,
    skipped: string | null,
  ): void {
    if (skipped) {
      this.logger.log(`The reminders of ${slug} were not sent (${skipped})`);
      return;
    }
    this.logger.log(`The reminders of ${slug}: ${sent} sent, ${failed} failed`);
  }

  failed(slug: string, message: string): void {
    this.logger.error(`The reminders of ${slug} failed: ${message}`);
  }
}
