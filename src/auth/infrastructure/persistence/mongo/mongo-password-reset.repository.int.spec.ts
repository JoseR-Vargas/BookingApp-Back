import { Connection, Types } from 'mongoose';
import { describePasswordResetRepositoryContract } from '../../../application/ports/password-reset-repository.contract';
import {
  clearTestCollections,
  closeTestMongo,
  connectTestMongo,
} from '../../../../shared/testing/mongo-test-connection';
import { tenantScopeStorage } from '../../../../shared/infrastructure/tenancy/tenant-scope.storage';
import {
  AdminPasswordResetRecord,
  AdminPasswordResetSchema,
} from './admin-password-reset.entity';
import { MongoPasswordResetRepository } from './mongo-password-reset.repository';

/** Runs the shared port contract against MongoDB, plus its indexes (spec 42). */
describe('MongoPasswordResetRepository', () => {
  let connection: Connection;

  const modelOf = async () => {
    const model = connection.model(
      AdminPasswordResetRecord.name,
      AdminPasswordResetSchema,
    );
    await model.init();
    return model;
  };

  beforeAll(async () => {
    connection = await connectTestMongo();
  });

  afterAll(async () => {
    await closeTestMongo(connection);
  });

  describePasswordResetRepositoryContract('MongoDB', async () => {
    await clearTestCollections(connection);
    const repo = new MongoPasswordResetRepository(await modelOf());
    const otherBusiness = new Types.ObjectId().toHexString();
    return {
      issuer: repo,
      redeemer: repo,
      inOtherBusiness: (fn) =>
        tenantScopeStorage.run({ tenantId: otherBusiness, slug: 'other' }, fn),
    };
  });

  it('lives in admin_password_resets with a unique tokenHash and a TTL on expiresAt', async () => {
    await modelOf();
    const indexes = await connection
      .collection('admin_password_resets')
      .indexes();
    const ttl = indexes.find((index) => index.key.expiresAt === 1);
    expect(ttl?.expireAfterSeconds).toBe(0);
    const unique = indexes.find(
      (index) =>
        Object.keys(index.key).length === 1 && index.key.tokenHash === 1,
    );
    expect(unique?.unique).toBe(true);
  });

  it('stamps the business on every link and stores the hash only', async () => {
    await clearTestCollections(connection);
    const repo = new MongoPasswordResetRepository(await modelOf());
    await repo.create({
      userId: '0123456789abcdef01234567',
      tokenHash: 'hash-only',
      createdAt: new Date('2026-12-15T10:00:00Z'),
      expiresAt: new Date('2026-12-15T10:30:00Z'),
    });
    const [raw] = await connection
      .collection('admin_password_resets')
      .find({})
      .toArray();
    expect(raw.tenantId).toBeInstanceOf(Types.ObjectId);
    expect(raw.userId).toBeInstanceOf(Types.ObjectId);
    expect(raw).toMatchObject({ tokenHash: 'hash-only', usedAt: null });
    expect(Object.keys(raw).sort()).toEqual(
      [
        '_id',
        'createdAt',
        'expiresAt',
        'tenantId',
        'tokenHash',
        'usedAt',
        'userId',
      ].sort(),
    );
  });

  it('treats a filter operator that comes as data as a value (sanitizeFilter, spec 42)', async () => {
    await clearTestCollections(connection);
    const repo = new MongoPasswordResetRepository(await modelOf());
    await repo.create({
      userId: '0123456789abcdef01234567',
      tokenHash: 'hash-a',
      createdAt: new Date('2026-12-15T10:00:00Z'),
      expiresAt: new Date('2026-12-15T10:30:00Z'),
    });
    // Wrapped in `$eq`, the operator is a value: it never matches the stored link.
    await expect(
      repo.findByTokenHash({ $ne: 'x' } as unknown as string),
    ).rejects.toThrow(/Cast to string failed/);
  });

  it('lets exactly one of 10 concurrent claims of a link win (spec 42, independent verification probe)', async () => {
    await clearTestCollections(connection);
    const repo = new MongoPasswordResetRepository(await modelOf());
    await repo.create({
      userId: '0123456789abcdef01234567',
      tokenHash: 'race-hash',
      createdAt: new Date('2026-12-15T10:00:00Z'),
      expiresAt: new Date('2099-12-15T10:30:00Z'),
    });
    const link = await repo.findByTokenHash('race-hash');
    if (!link) throw new Error('the link was not stored');
    const claims = await Promise.all(
      Array.from({ length: 10 }, () =>
        repo.markUsed(link.id, new Date('2026-12-15T10:05:00Z')),
      ),
    );
    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it('never runs an operator sent as the token hash (sanitizeFilter, spec 42 probe)', async () => {
    await clearTestCollections(connection);
    const repo = new MongoPasswordResetRepository(await modelOf());
    await repo.create({
      userId: '0123456789abcdef01234567',
      tokenHash: 'a-real-hash',
      createdAt: new Date('2026-12-15T10:00:00Z'),
      expiresAt: new Date('2099-12-15T10:30:00Z'),
    });
    await expect(
      repo.findByTokenHash({ $ne: null } as unknown as string),
    ).rejects.toThrow(/Cast to string/);
  });
});
