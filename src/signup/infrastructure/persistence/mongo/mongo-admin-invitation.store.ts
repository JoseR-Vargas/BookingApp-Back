import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AdminInvitationStore } from '../../../application/ports/admin-invitation-store.port';
import {
  AdminInvitation,
  NewAdminInvitation,
} from '../../../domain/admin-invitation';
import { AdminInvitationRecord } from './admin-invitation.entity';

type StoredInvitation = AdminInvitationRecord & { _id: Types.ObjectId };

const toInvitation = (record: StoredInvitation): AdminInvitation => ({
  id: record._id.toHexString(),
  adminUserId: record.adminUserId.toHexString(),
  tokenHash: record.tokenHash,
  expiresAt: new Date(record.expiresAt),
  usedAt: record.usedAt ? new Date(record.usedAt) : null,
  revokedAt: record.revokedAt ? new Date(record.revokedAt) : null,
  createdAt: new Date(record.createdAt),
});

/** Reads and writes `admin_invitations` (scoped by business, spec 51). */
@Injectable()
export class MongoAdminInvitationStore implements AdminInvitationStore {
  constructor(
    @InjectModel(AdminInvitationRecord.name)
    private readonly model: Model<AdminInvitationRecord>,
  ) {}

  async create(invitation: NewAdminInvitation): Promise<void> {
    await this.model.create({
      adminUserId: new Types.ObjectId(invitation.adminUserId),
      tokenHash: invitation.tokenHash,
      expiresAt: invitation.expiresAt,
      createdAt: invitation.createdAt,
      usedAt: null,
      revokedAt: null,
    });
  }

  async revokeAllOfUser(adminUserId: string, at: Date): Promise<void> {
    if (!Types.ObjectId.isValid(adminUserId)) return;
    await this.model
      .updateMany(
        {
          adminUserId: new Types.ObjectId(adminUserId),
          usedAt: null,
          revokedAt: null,
        },
        { $set: { revokedAt: at } },
      )
      .exec();
  }

  async findByTokenHash(tokenHash: string): Promise<AdminInvitation | null> {
    const record = await this.model
      .findOne({ tokenHash })
      .lean<StoredInvitation>()
      .exec();
    return record ? toInvitation(record) : null;
  }

  async markUsed(id: string, at: Date): Promise<boolean> {
    if (!Types.ObjectId.isValid(id)) return false;
    const marked = await this.model
      .findOneAndUpdate(
        { _id: new Types.ObjectId(id), usedAt: null, revokedAt: null },
        { $set: { usedAt: at } },
      )
      .lean()
      .exec();
    return marked !== null;
  }

  async list(): Promise<AdminInvitation[]> {
    const records = await this.model
      .find({})
      .sort({ createdAt: -1 })
      .lean<StoredInvitation[]>()
      .exec();
    return records.map(toInvitation);
  }
}
