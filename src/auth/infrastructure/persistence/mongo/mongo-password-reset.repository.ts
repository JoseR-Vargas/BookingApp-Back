import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  PasswordResetIssuer,
  PasswordResetRedeemer,
} from '../../../application/ports/password-reset.ports';
import {
  NewPasswordReset,
  PasswordReset,
} from '../../../domain/password-reset';
import { AdminPasswordResetRecord } from './admin-password-reset.entity';

type StoredReset = AdminPasswordResetRecord & { _id: Types.ObjectId };

const toPasswordReset = (record: StoredReset): PasswordReset => ({
  id: record._id.toHexString(),
  userId: record.userId.toHexString(),
  tokenHash: record.tokenHash,
  expiresAt: new Date(record.expiresAt),
  usedAt: record.usedAt ? new Date(record.usedAt) : null,
  createdAt: new Date(record.createdAt),
});

/** Reads and writes `admin_password_resets` (scoped by business, TTL on `expiresAt`). */
@Injectable()
export class MongoPasswordResetRepository
  implements PasswordResetIssuer, PasswordResetRedeemer
{
  constructor(
    @InjectModel(AdminPasswordResetRecord.name)
    private readonly model: Model<AdminPasswordResetRecord>,
  ) {}

  async create(reset: NewPasswordReset): Promise<void> {
    await this.model.create({
      userId: new Types.ObjectId(reset.userId),
      tokenHash: reset.tokenHash,
      expiresAt: reset.expiresAt,
      createdAt: reset.createdAt,
      usedAt: null,
    });
  }

  async invalidateAllOfUser(userId: string): Promise<void> {
    if (!Types.ObjectId.isValid(userId)) return;
    await this.model.deleteMany({ userId: new Types.ObjectId(userId) }).exec();
  }

  async findByTokenHash(tokenHash: string): Promise<PasswordReset | null> {
    const record = await this.model
      .findOne({ tokenHash })
      .lean<StoredReset>()
      .exec();
    return record ? toPasswordReset(record) : null;
  }

  async markUsed(id: string, at: Date): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) return false;
    const marked = await this.model
      .findOneAndUpdate(
        { _id: new Types.ObjectId(id), usedAt: null },
        { $set: { usedAt: at } },
      )
      .lean()
      .exec();
    return marked !== null;
  }
}
