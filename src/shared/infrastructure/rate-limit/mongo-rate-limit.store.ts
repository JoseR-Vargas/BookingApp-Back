// ===== CONTADORES EN MONGODB =====
// The collection `rate_limits` (spec 41): one document per scope, key and window. A TTL index on
// `expiresAt` deletes each document once its window is over. The collection holds no business data,
// so it is outside the tenant scope plugin on purpose.
import type { Connection } from 'mongoose';

/** One counter: `_id` is `${scope}:${key}:${windowStart}`. */
export interface RateLimitDocument {
  _id: string;
  count: number;
  expiresAt: Date;
}

export const RATE_LIMITS_COLLECTION = 'rate_limits';

/** The part of a MongoDB collection the store uses (the driver's `Collection` honors it). */
export interface RateLimitCollection {
  findOneAndUpdate(
    filter: { _id: string },
    update: {
      $inc: { count: number };
      $setOnInsert: { expiresAt: Date };
    },
    options: {
      upsert: true;
      returnDocument: 'after';
      includeResultMetadata: false;
    },
  ): Promise<unknown>;
  findOne(filter: { _id: string }): Promise<unknown>;
  updateOne(
    filter: { _id: string; count: { $gt: number } },
    update: { $inc: { count: number } },
  ): Promise<unknown>;
  createIndex(
    keys: { expiresAt: 1 },
    options: { expireAfterSeconds: 0; name: string },
  ): Promise<unknown>;
}

const DUPLICATE_KEY = 11000;

const isDuplicateKey = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === DUPLICATE_KEY;

const countOf = (document: unknown): number => {
  const count = (document as Partial<RateLimitDocument> | null)?.count;
  return typeof count === 'number' ? count : 0;
};

/**
 * Increments and reads the counters. Every increment is ONE atomic `findOneAndUpdate` with `$inc`
 * and `upsert`, so concurrent attempts (on one instance or on several) never lose a count.
 */
export class MongoRateLimitStore {
  private indexed: Promise<unknown> | null = null;

  constructor(private readonly collection: RateLimitCollection) {}

  /** Adds one attempt to the counter `id` and resolves the count after it. */
  async increment(id: string, expiresAt: Date): Promise<number> {
    await this.ensureIndex();
    try {
      return countOf(await this.upsert(id, expiresAt));
    } catch (error) {
      // Two first attempts of a window may race to insert the same `_id`: the loser retries once
      // and finds the document the winner created.
      if (!isDuplicateKey(error)) throw error;
      return countOf(await this.upsert(id, expiresAt));
    }
  }

  /** Takes one attempt back from the counter `id`, atomically and never below zero. */
  async decrement(id: string): Promise<void> {
    await this.collection.updateOne(
      { _id: id, count: { $gt: 0 } },
      { $inc: { count: -1 } },
    );
  }

  /** The attempts counted so far under `id` (0 when there is none). */
  async count(id: string): Promise<number> {
    return countOf(await this.collection.findOne({ _id: id }));
  }

  private upsert(id: string, expiresAt: Date): Promise<unknown> {
    return this.collection.findOneAndUpdate(
      { _id: id },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
      { upsert: true, returnDocument: 'after', includeResultMetadata: false },
    );
  }

  /** Creates the TTL index once per store; a failure is retried on the next attempt. */
  private ensureIndex(): Promise<unknown> {
    if (!this.indexed) {
      this.indexed = this.collection
        .createIndex(
          { expiresAt: 1 },
          { expireAfterSeconds: 0, name: 'rate_limits_ttl' },
        )
        .catch((error: unknown) => {
          this.indexed = null;
          throw error;
        });
    }
    return this.indexed;
  }
}

/**
 * The store over the `rate_limits` collection of a Mongoose connection. The Mongoose collection
 * buffers until the connection is open and forwards to the driver, whose methods honor
 * `RateLimitCollection`; its generic typing does not say so, hence the cast.
 */
export function rateLimitStoreOn(connection: Connection): MongoRateLimitStore {
  return new MongoRateLimitStore(
    connection.collection(
      RATE_LIMITS_COLLECTION,
    ) as unknown as RateLimitCollection,
  );
}
