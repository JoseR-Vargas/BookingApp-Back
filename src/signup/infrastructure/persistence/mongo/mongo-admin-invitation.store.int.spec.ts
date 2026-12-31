import { Connection, Types } from 'mongoose';
import { describeAdminInvitationStoreContract } from '../../../application/ports/admin-invitation-store.contract';
import {
  clearTestCollections,
  closeTestMongo,
  connectTestMongo,
} from '../../../../shared/testing/mongo-test-connection';
import { tenantScopeStorage } from '../../../../shared/infrastructure/tenancy/tenant-scope.storage';
import {
  AdminInvitationRecord,
  AdminInvitationSchema,
} from './admin-invitation.entity';
import { MongoAdminInvitationStore } from './mongo-admin-invitation.store';

/** Runs the shared port contract against MongoDB, plus its indexes (spec 51). */
describe('MongoAdminInvitationStore', () => {
  let connection: Connection;

  const modelOf = async () => {
    const model = connection.model(
      AdminInvitationRecord.name,
      AdminInvitationSchema,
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

  describeAdminInvitationStoreContract('MongoDB', async () => {
    await clearTestCollections(connection);
    const store = new MongoAdminInvitationStore(await modelOf());
    const otherBusiness = new Types.ObjectId().toHexString();
    return {
      store,
      inOtherBusiness: (fn) =>
        tenantScopeStorage.run({ tenantId: otherBusiness, slug: 'other' }, fn),
    };
  });

  it('lives in admin_invitations with a unique tokenHash and no TTL', async () => {
    await modelOf();
    const indexes = await connection.collection('admin_invitations').indexes();
    const unique = indexes.find((index) => {
      const key = index.key as Record<string, unknown>;
      return Object.keys(key).length === 1 && key.tokenHash === 1;
    });
    expect(unique?.unique).toBe(true);
    expect(
      indexes.some((index) => index.expireAfterSeconds !== undefined),
    ).toBe(false);
  });

  it('stamps the business on every link and stores the hash only', async () => {
    await clearTestCollections(connection);
    const store = new MongoAdminInvitationStore(await modelOf());
    await store.create({
      adminUserId: '0123456789abcdef01234567',
      tokenHash: 'hash-only',
      createdAt: new Date('2026-12-30T10:00:00Z'),
      expiresAt: new Date('2027-01-06T10:00:00Z'),
    });
    const [raw] = await connection
      .collection('admin_invitations')
      .find({})
      .toArray();
    expect(raw.tenantId).toBeInstanceOf(Types.ObjectId);
    expect(raw.adminUserId).toBeInstanceOf(Types.ObjectId);
    expect(raw).toMatchObject({
      tokenHash: 'hash-only',
      usedAt: null,
      revokedAt: null,
    });
    expect(Object.keys(raw).sort()).toEqual(
      [
        '_id',
        'adminUserId',
        'createdAt',
        'expiresAt',
        'revokedAt',
        'tenantId',
        'tokenHash',
        'usedAt',
      ].sort(),
    );
  });

  it('lets exactly one of 10 concurrent claims of a link win', async () => {
    await clearTestCollections(connection);
    const store = new MongoAdminInvitationStore(await modelOf());
    await store.create({
      adminUserId: '0123456789abcdef01234567',
      tokenHash: 'race-hash',
      createdAt: new Date('2026-12-30T10:00:00Z'),
      expiresAt: new Date('2099-01-06T10:00:00Z'),
    });
    const link = await store.findByTokenHash('race-hash');
    const claims = await Promise.all(
      Array.from({ length: 10 }, () =>
        store.markUsed(link!.id, new Date('2026-12-30T11:00:00Z')),
      ),
    );
    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it('never runs an operator sent as the token hash (sanitizeFilter)', async () => {
    await clearTestCollections(connection);
    const store = new MongoAdminInvitationStore(await modelOf());
    await expect(
      store.findByTokenHash({ $ne: null } as unknown as string),
    ).rejects.toThrow(/Cast to string/);
  });
});
