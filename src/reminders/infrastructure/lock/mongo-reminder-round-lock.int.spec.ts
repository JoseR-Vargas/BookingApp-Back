import { Connection } from 'mongoose';
import {
  clearTestCollections,
  closeTestMongo,
  connectTestMongo,
} from '../../../shared/testing/mongo-test-connection';
import {
  MongoReminderRoundLock,
  REMINDER_ROUNDS_COLLECTION,
  reminderRoundLockOn,
} from './mongo-reminder-round-lock';

const NOW = new Date('2026-12-27T12:00:00Z');
const LEASE = 60_000;
const later = (ms: number) => new Date(NOW.getTime() + ms);

/** The lock of the round of reminders (spec 46), against the integration database. */
describe('MongoReminderRoundLock (MongoDB)', () => {
  let connection: Connection;
  let lock: MongoReminderRoundLock;

  beforeAll(async () => {
    connection = await connectTestMongo();
  });

  beforeEach(async () => {
    await clearTestCollections(connection);
    await connection.collection(REMINDER_ROUNDS_COLLECTION).deleteMany({});
    lock = reminderRoundLockOn(connection);
  });

  afterAll(async () => {
    await closeTestMongo(connection);
  });

  it('takes the lease on the first round, with no cursor', async () => {
    const lease = await lock.acquire(NOW, LEASE);

    expect(typeof lease?.token).toBe('string');
    expect(lease?.cursorTenantId).toBeNull();
  });

  it('answers busy while the lease is held', async () => {
    await lock.acquire(NOW, LEASE);

    expect(await lock.acquire(later(1000), LEASE)).toBeNull();
  });

  it('gives the lease to only one of two simultaneous rounds', async () => {
    const leases = await Promise.all([
      lock.acquire(NOW, LEASE),
      lock.acquire(NOW, LEASE),
      reminderRoundLockOn(connection).acquire(NOW, LEASE),
    ]);

    expect(leases.filter((lease) => lease !== null)).toHaveLength(1);
  });

  it('frees the lease and keeps the cursor for the next round', async () => {
    const lease = await lock.acquire(NOW, LEASE);
    await lock.release(lease!.token, 'tenant-2', later(2000));

    const next = await lock.acquire(later(3000), LEASE);

    expect(next?.cursorTenantId).toBe('tenant-2');
    const stored = await connection
      .collection(REMINDER_ROUNDS_COLLECTION)
      .findOne({ _id: 'global' as never });
    expect(stored?.lastRunAt).toEqual(later(2000));
  });

  it('frees an expired lease that was never released', async () => {
    await lock.acquire(NOW, LEASE);

    expect(await lock.acquire(later(LEASE), LEASE)).not.toBeNull();
  });

  it('ignores the release of a holder whose lease was taken by another', async () => {
    const stale = await lock.acquire(NOW, LEASE);
    const fresh = await lock.acquire(later(LEASE + 1), LEASE);

    await lock.release(stale!.token, 'stale-cursor', later(LEASE + 2));

    expect(fresh).not.toBeNull();
    expect(await lock.acquire(later(LEASE + 3), LEASE)).toBeNull();
  });

  it('takes the lease when the document has no lockedUntil', async () => {
    await connection
      .collection(REMINDER_ROUNDS_COLLECTION)
      .insertOne({ _id: 'global' as never, cursorTenantId: 't2' });

    const lease = await lock.acquire(NOW, LEASE);

    expect(lease?.cursorTenantId).toBe('t2');
  });
});
