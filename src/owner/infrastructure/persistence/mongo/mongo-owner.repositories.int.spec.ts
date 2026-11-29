import { Connection, Types } from 'mongoose';
import {
  clearTestCollections,
  closeTestMongo,
  connectTestMongo,
} from '../../../../shared/testing/mongo-test-connection';
import {
  MongoOwnerSessionRepository,
  MongoOwnerUserRepository,
} from './mongo-owner.repositories';
import {
  OwnerSessionRecord,
  OwnerSessionSchema,
  OwnerUserRecord,
  OwnerUserSchema,
} from './owner.entities';

/** The owner collections against MongoDB (`npm run test:int`). */
describe('Mongo owner repositories (spec 27)', () => {
  let connection: Connection;
  let users: MongoOwnerUserRepository;
  let sessions: MongoOwnerSessionRepository;

  beforeAll(async () => {
    connection = await connectTestMongo();
  });
  afterAll(async () => {
    await closeTestMongo(connection);
  });
  beforeEach(async () => {
    await clearTestCollections(connection);
    const userModel = connection.model(OwnerUserRecord.name, OwnerUserSchema);
    const sessionModel = connection.model(
      OwnerSessionRecord.name,
      OwnerSessionSchema,
    );
    await userModel.init();
    await sessionModel.init();
    users = new MongoOwnerUserRepository(userModel);
    sessions = new MongoOwnerSessionRepository(sessionModel);
  });

  const draft = (email = 'owner@example.com') => ({
    email,
    passwordHash: 'hash',
    createdAt: new Date('2026-11-28T00:00:00.000Z'),
  });

  it('creates an owner, finds it by email and by id, and keeps the hash out of the account', async () => {
    const created = await users.create(draft());
    expect(created).toMatchObject({ email: 'owner@example.com' });
    expect(created).not.toHaveProperty('passwordHash');
    const found = await users.findCredentialsByEmail('owner@example.com');
    expect(found?.passwordHash).toBe('hash');
    expect(await users.findById(created!.id)).toMatchObject({
      email: 'owner@example.com',
    });
    expect(await users.findById('not-an-id')).toBeNull();
  });

  it('refuses a second account with the same email (null, not an exception)', async () => {
    await users.create(draft());
    expect(await users.create(draft())).toBeNull();
  });

  it('stores a session by token hash and revokes it', async () => {
    const session = {
      ownerId: new Types.ObjectId().toHexString(),
      tokenHash: 'h1',
      createdAt: new Date('2026-11-28T00:00:00.000Z'),
      expiresAt: new Date('2026-12-05T00:00:00.000Z'),
    };
    await sessions.create(session);
    expect(await sessions.findByTokenHash('h1')).toEqual(session);
    await sessions.revokeByTokenHash('h1');
    expect(await sessions.findByTokenHash('h1')).toBeNull();
  });

  it('declares the unique email index and the TTL on expiresAt', async () => {
    const sessionIndexes = await connection
      .collection('owner_sessions')
      .indexes();
    expect(
      sessionIndexes.find((i) => i.key.expiresAt === 1)?.expireAfterSeconds,
    ).toBe(0);
    const userIndexes = await connection.collection('owner_users').indexes();
    expect(userIndexes.find((i) => i.key.email === 1)?.unique).toBe(true);
  });
});
