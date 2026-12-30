// ===== CANDADO EN MONGODB =====
// The collection `reminder_rounds` (spec 46): one document, `_id: 'global'`,
// with the lease of the round in progress and the cursor of the next one. It
// holds no business data, so it is outside the tenant scope plugin on purpose.

import { randomUUID } from 'node:crypto';
import type { Connection } from 'mongoose';
import {
  ReminderRoundLease,
  ReminderRoundLock,
} from '../../application/ports/reminder-round-lock.port';

export const REMINDER_ROUNDS_COLLECTION = 'reminder_rounds';
const ROUND_ID = 'global';

/** The one document of the collection. */
export interface ReminderRoundDocument {
  _id: string;
  lockedUntil: Date;
  owner: string | null;
  cursorTenantId: string | null;
  lastRunAt: Date | null;
}

/** The part of a MongoDB collection the lock uses (the driver's `Collection` honors it). */
export interface ReminderRoundCollection {
  findOneAndUpdate(
    filter: object,
    update: object,
    options: {
      upsert: true;
      returnDocument: 'after';
      includeResultMetadata: false;
    },
  ): Promise<unknown>;
  updateOne(filter: object, update: object): Promise<unknown>;
}

const DUPLICATE_KEY = 11000;

const isDuplicateKey = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === DUPLICATE_KEY;

/**
 * Takes the lease with ONE atomic `findOneAndUpdate`: it matches only a free
 * (or expired) lease. When the lease is held the filter matches nothing, the
 * upsert tries to insert the same `_id` and fails with a duplicate key: busy.
 */
export class MongoReminderRoundLock implements ReminderRoundLock {
  constructor(private readonly collection: ReminderRoundCollection) {}

  async acquire(
    now: Date,
    leaseMs: number,
  ): Promise<ReminderRoundLease | null> {
    const token = randomUUID();
    try {
      const document = (await this.collection.findOneAndUpdate(
        {
          _id: ROUND_ID,
          // A document without a valid lease (edited by hand) must not block every round for good.
          $or: [
            { lockedUntil: { $lte: now } },
            { lockedUntil: { $exists: false } },
            { lockedUntil: null },
          ],
        },
        {
          $set: {
            lockedUntil: new Date(now.getTime() + leaseMs),
            owner: token,
          },
          $setOnInsert: { cursorTenantId: null, lastRunAt: null },
        },
        { upsert: true, returnDocument: 'after', includeResultMetadata: false },
      )) as Partial<ReminderRoundDocument> | null;
      return { token, cursorTenantId: document?.cursorTenantId ?? null };
    } catch (error) {
      if (isDuplicateKey(error)) return null;
      throw error;
    }
  }

  async release(
    token: string,
    cursorTenantId: string | null,
    now: Date,
  ): Promise<void> {
    // Only the holder releases: a round whose lease expired and was taken by another changes nothing.
    await this.collection.updateOne(
      { _id: ROUND_ID, owner: token },
      {
        $set: { lockedUntil: now, owner: null, cursorTenantId, lastRunAt: now },
      },
    );
  }
}

/**
 * The lock over the `reminder_rounds` collection of a Mongoose connection. The
 * driver's methods honor `ReminderRoundCollection`; its generic typing does
 * not say so, hence the cast.
 */
export function reminderRoundLockOn(
  connection: Connection,
): MongoReminderRoundLock {
  return new MongoReminderRoundLock(
    connection.collection(
      REMINDER_ROUNDS_COLLECTION,
    ) as unknown as ReminderRoundCollection,
  );
}
