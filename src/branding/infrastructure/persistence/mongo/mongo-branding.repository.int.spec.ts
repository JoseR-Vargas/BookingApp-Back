import { TEST_TENANT_ID } from '../../../../shared/testing/test-tenant';
import { Connection, Types } from 'mongoose';
import { tenantScopeStorage } from '../../../../shared/infrastructure/tenancy/tenant-scope.storage';
import { describeBrandingRepositoryContract } from '../../../application/ports/branding-repository.contract';
import {
  clearTestCollections,
  closeTestMongo,
  connectTestMongo,
} from '../../../../shared/testing/mongo-test-connection';
import {
  BRANDING_KEY,
  BrandingRecord,
  BrandingSchema,
} from './branding.entity';
import { MongoBrandingRepository } from './mongo-branding.repository';

/** Runs the shared port contract against MongoDB (`npm run test:int`). */
describe('MongoBrandingRepository', () => {
  let connection: Connection;

  beforeAll(async () => {
    connection = await connectTestMongo();
  });

  afterAll(async () => {
    await closeTestMongo(connection);
  });

  describeBrandingRepositoryContract('MongoDB', async () => {
    await clearTestCollections(connection);
    const model = connection.model(BrandingRecord.name, BrandingSchema);
    await model.init();
    const repo = new MongoBrandingRepository(model);
    const collection = connection.collection('branding');
    return {
      reader: repo,
      writer: repo,
      seedLegacyDocument: async (doc) => {
        await collection.insertOne({
          tenantId: TEST_TENANT_ID,
          key: BRANDING_KEY,
          ...doc,
        });
      },
      countDocuments: () => collection.countDocuments(),
    };
  });

  describe('hero photo (spec 61)', () => {
    const photo = {
      mimeType: 'image/png' as const,
      data: Buffer.from([1, 2, 3]),
      focus: { x: 50, y: 50 },
      intensity: 'medium' as const,
      updatedAt: new Date(1_700_000_000_000),
    };
    const repository = async () => {
      await clearTestCollections(connection);
      const model = connection.model(BrandingRecord.name, BrandingSchema);
      await model.init();
      return new MongoBrandingRepository(model);
    };

    it('never asks Mongo for the bytes when it reads or saves the branding', async () => {
      const repo = await repository();
      await repo.saveHeroImage(photo);
      const projections: unknown[] = [];
      connection.set(
        'debug',
        (
          _collection: string,
          _method: string,
          _filter: unknown,
          ...rest: { projection?: unknown }[]
        ) => projections.push(rest[rest.length - 1]?.projection),
      );
      try {
        await repo.find();
        await repo.saveHomeTexts({});
        await repo.saveHeroSettings(photo);
      } finally {
        connection.set('debug', false);
      }
      expect(projections).toEqual(
        Array.from({ length: 3 }, () => ({ 'heroImage.data': 0 })),
      );
    });

    it('belongs to one business only', async () => {
      const repo = await repository();
      await repo.saveHeroImage(photo);
      const other = { tenantId: new Types.ObjectId().toString(), slug: 'otro' };
      await tenantScopeStorage.run(other, async () => {
        await expect(repo.findHeroImage()).resolves.toBeNull();
        await expect(repo.saveHeroSettings(photo)).resolves.toBeNull();
        await repo.deleteHeroImage();
      });
      await expect(repo.findHeroImage()).resolves.not.toBeNull();
    });
  });
});
