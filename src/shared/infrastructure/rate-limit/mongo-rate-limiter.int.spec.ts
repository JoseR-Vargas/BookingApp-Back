import { Collection, Connection } from 'mongoose';
import {
  clearTestCollections,
  closeTestMongo,
  connectTestMongo,
} from '../../testing/mongo-test-connection';
import {
  MongoRateLimiter,
  RATE_LIMITS_COLLECTION,
  RateLimitDocument,
} from './mongo-rate-limiter';
import {
  MongoRateLimitStore,
  rateLimitStoreOn,
} from './mongo-rate-limit.store';

const MINUTE = 60_000;
const WINDOW_START = Date.parse('2026-12-14T10:00:00Z');

/** The shared counter of every limiter (spec 41), against the integration database. */
describe('MongoRateLimiter (MongoDB)', () => {
  let connection: Connection;
  let store: MongoRateLimitStore;
  let now: number;
  const clock = { now: () => new Date(now) };

  const limiter = (scope: string, max: number, windowMs = MINUTE) =>
    new MongoRateLimiter(store, clock, { scope, max, windowMs });

  const docs = () =>
    connection.collection(RATE_LIMITS_COLLECTION) as unknown as Collection;

  beforeAll(async () => {
    connection = await connectTestMongo();
  });

  beforeEach(async () => {
    await clearTestCollections(connection);
    store = rateLimitStoreOn(connection);
    now = WINDOW_START + 5_000;
  });

  afterAll(async () => {
    await clearTestCollections(connection);
    await closeTestMongo(connection);
  });

  it('allows `max` attempts per window and key, refuses the next and says when to retry', async () => {
    const login = limiter('login', 2);
    expect(await login.retryAfter('ip-1')).toBe(0);
    expect(await login.tryConsume('ip-1')).toBe(true);
    expect(await login.retryAfter('ip-1')).toBe(0);
    expect(await login.tryConsume('ip-1')).toBe(true);
    expect(await login.retryAfter('ip-1')).toBe(55);
    expect(await login.tryConsume('ip-1')).toBe(false);
    expect(await login.tryConsume('ip-2')).toBe(true);
  });

  it('stores one document per scope, key and window, with a TTL index on expiresAt', async () => {
    await limiter('login', 5).tryConsume('ana@sur.uy');
    await limiter('login', 5).tryConsume('ana@sur.uy');
    const stored = (await docs()
      .find({})
      .toArray()) as unknown as RateLimitDocument[];
    expect(stored).toEqual([
      {
        _id: `login:ana@sur.uy:${WINDOW_START}`,
        count: 2,
        expiresAt: new Date(WINDOW_START + MINUTE),
      },
    ]);
    const indexes = await docs().indexes();
    expect(indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { expiresAt: 1 },
          expireAfterSeconds: 0,
        }),
      ]),
    );
  });

  it('counts atomically under concurrent attempts', async () => {
    const login = limiter('login', 5);
    const results = await Promise.all(
      Array.from({ length: 25 }, () => login.tryConsume('ip-1')),
    );
    expect(results.filter(Boolean)).toHaveLength(5);
    const stored = (await docs().findOne({
      _id: `login:ip-1:${WINDOW_START}` as never,
    })) as unknown as RateLimitDocument;
    expect(stored.count).toBe(25);
  });

  it('shares the counter between two instances (two backends) of the same scope', async () => {
    const first = new MongoRateLimiter(rateLimitStoreOn(connection), clock, {
      scope: 'public',
      max: 3,
      windowMs: MINUTE,
    });
    const second = limiter('public', 3);
    expect(await first.tryConsume('ip-1')).toBe(true);
    expect(await second.tryConsume('ip-1')).toBe(true);
    expect(await first.tryConsume('ip-1')).toBe(true);
    expect(await second.tryConsume('ip-1')).toBe(false);
  });

  it('starts a new window once the window is over', async () => {
    const login = limiter('login', 1);
    expect(await login.tryConsume('ip-1')).toBe(true);
    expect(await login.tryConsume('ip-1')).toBe(false);
    now = WINDOW_START + MINUTE - 1;
    expect(await login.tryConsume('ip-1')).toBe(false);
    now = WINDOW_START + MINUTE;
    expect(await login.retryAfter('ip-1')).toBe(0);
    expect(await login.tryConsume('ip-1')).toBe(true);
  });

  it('keeps the scopes apart for the same key', async () => {
    const signup = limiter('signup', 1);
    const owner = limiter('owner-login', 1);
    expect(await signup.tryConsume('1.1.1.1')).toBe(true);
    expect(await signup.tryConsume('1.1.1.1')).toBe(false);
    expect(await owner.tryConsume('1.1.1.1')).toBe(true);
    expect(await owner.tryConsume('1.1.1.1')).toBe(false);
  });
});
