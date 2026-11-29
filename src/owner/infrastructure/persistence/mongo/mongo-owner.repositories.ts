import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  OwnerSessionReader,
  OwnerSessionWriter,
} from '../../../application/ports/owner-session.ports';
import {
  OwnerUserReader,
  OwnerUserWriter,
} from '../../../application/ports/owner-user.ports';
import {
  NewOwnerUser,
  OwnerCredentials,
  OwnerSession,
  OwnerUser,
} from '../../../domain/owner-user';
import { OwnerSessionRecord, OwnerUserRecord } from './owner.entities';

type StoredUser = OwnerUserRecord & { _id: Types.ObjectId };
type StoredSession = OwnerSessionRecord & { _id: Types.ObjectId };

const DUPLICATE_KEY = 11000;

const toUser = (record: StoredUser): OwnerUser => ({
  id: record._id.toHexString(),
  email: record.email,
  createdAt: new Date(record.createdAt),
});

/** Reads and writes `owner_users`. */
@Injectable()
export class MongoOwnerUserRepository
  implements OwnerUserReader, OwnerUserWriter
{
  constructor(
    @InjectModel(OwnerUserRecord.name)
    private readonly model: Model<OwnerUserRecord>,
  ) {}

  async findCredentialsByEmail(
    email: string,
  ): Promise<OwnerCredentials | null> {
    const record = await this.model
      .findOne({ email })
      .lean<StoredUser>()
      .exec();
    return record
      ? { user: toUser(record), passwordHash: record.passwordHash }
      : null;
  }

  async findById(id: string): Promise<OwnerUser | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const record = await this.model.findById(id).lean<StoredUser>().exec();
    return record ? toUser(record) : null;
  }

  async create(input: NewOwnerUser): Promise<OwnerUser | null> {
    try {
      const created = await this.model.create(input);
      return toUser(created.toObject() as StoredUser);
    } catch (error) {
      if ((error as { code?: number }).code === DUPLICATE_KEY) return null;
      throw error;
    }
  }
}

/** Reads and writes `owner_sessions` (TTL on `expiresAt`). */
@Injectable()
export class MongoOwnerSessionRepository
  implements OwnerSessionReader, OwnerSessionWriter
{
  constructor(
    @InjectModel(OwnerSessionRecord.name)
    private readonly model: Model<OwnerSessionRecord>,
  ) {}

  async findByTokenHash(tokenHash: string): Promise<OwnerSession | null> {
    const record = await this.model
      .findOne({ tokenHash })
      .lean<StoredSession>()
      .exec();
    return record
      ? {
          ownerId: record.ownerId.toHexString(),
          tokenHash: record.tokenHash,
          createdAt: new Date(record.createdAt),
          expiresAt: new Date(record.expiresAt),
        }
      : null;
  }

  async create(session: OwnerSession): Promise<void> {
    await this.model.create({
      ...session,
      ownerId: new Types.ObjectId(session.ownerId),
    });
  }

  async revokeByTokenHash(tokenHash: string): Promise<void> {
    await this.model.deleteOne({ tokenHash }).exec();
  }
}
