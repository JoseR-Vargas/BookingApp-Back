// ===== CANDADO EN MEMORIA =====
// The lock of the round for the unit tests (spec 46): the same lease rules as
// the MongoDB one, inside one process.

import {
  ReminderRoundLease,
  ReminderRoundLock,
} from '../../application/ports/reminder-round-lock.port';

export class InMemoryReminderRoundLock implements ReminderRoundLock {
  private lockedUntil = 0;
  private owner: string | null = null;
  private issued = 0;
  cursorTenantId: string | null = null;
  lastRunAt: Date | null = null;

  acquire(now: Date, leaseMs: number): Promise<ReminderRoundLease | null> {
    if (this.lockedUntil > now.getTime()) return Promise.resolve(null);
    this.issued += 1;
    this.owner = `lease-${this.issued}`;
    this.lockedUntil = now.getTime() + leaseMs;
    return Promise.resolve({
      token: this.owner,
      cursorTenantId: this.cursorTenantId,
    });
  }

  release(
    token: string,
    cursorTenantId: string | null,
    now: Date,
  ): Promise<void> {
    if (this.owner === token) {
      this.owner = null;
      this.lockedUntil = 0;
      this.cursorTenantId = cursorTenantId;
      this.lastRunAt = now;
    }
    return Promise.resolve();
  }
}
