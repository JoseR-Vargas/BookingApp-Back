import {
  MongoRateLimitStore,
  RateLimitCollection,
} from './mongo-rate-limit.store';
import { MongoRateLimiter } from './mongo-rate-limiter';

const clock = { now: () => new Date('2026-12-14T10:00:05Z') };
const policy = { scope: 'login', max: 2, windowMs: 60_000 };

function collection(
  overrides: Partial<RateLimitCollection> = {},
): RateLimitCollection {
  return {
    findOneAndUpdate: () => Promise.resolve({ count: 1 }),
    updateOne: () => Promise.resolve({}),
    findOne: () => Promise.resolve(null),
    createIndex: () => Promise.resolve('rate_limits_ttl'),
    ...overrides,
  };
}

describe('MongoRateLimitStore', () => {
  it('rejects when MongoDB fails while counting, so the edge can decide', async () => {
    const limiter = new MongoRateLimiter(
      new MongoRateLimitStore(
        collection({
          findOneAndUpdate: () => Promise.reject(new Error('mongo is down')),
        }),
      ),
      clock,
      policy,
    );
    await expect(limiter.tryConsume('ip-1')).rejects.toThrow('mongo is down');
  });

  it('rejects when the TTL index cannot be created, and tries again on the next attempt', async () => {
    const createIndex = jest
      .fn()
      .mockRejectedValueOnce(new Error('mongo is down'))
      .mockResolvedValue('rate_limits_ttl');
    const limiter = new MongoRateLimiter(
      new MongoRateLimitStore(collection({ createIndex })),
      clock,
      policy,
    );
    await expect(limiter.tryConsume('ip-1')).rejects.toThrow('mongo is down');
    await expect(limiter.tryConsume('ip-1')).resolves.toBe(true);
    expect(createIndex).toHaveBeenCalledTimes(2);
  });

  it('retries once when two first attempts race to insert the same counter', async () => {
    const findOneAndUpdate = jest
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error('E11000'), { code: 11000 }),
      )
      .mockResolvedValue({ count: 2 });
    const store = new MongoRateLimitStore(collection({ findOneAndUpdate }));
    await expect(store.increment('id', new Date())).resolves.toBe(2);
    expect(findOneAndUpdate).toHaveBeenCalledTimes(2);
  });
});
