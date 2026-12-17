import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { tenantScopePlugin } from '../../../../shared/infrastructure/mongo/tenant-scope.plugin';

/** A link to change the password of an account (spec 42). Private to this folder. */
@Schema({ collection: 'admin_password_resets', versionKey: false })
export class AdminPasswordResetRecord {
  /** The business of the account (spec 18): its links never serve another one. */
  @Prop({ type: Types.ObjectId, required: false, index: true })
  tenantId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  /** SHA-256 (hex) of the token. The plain token is never stored. */
  @Prop({ type: String, required: true })
  tokenHash: string;

  @Prop({ type: Date, required: true })
  expiresAt: Date;

  /** Set once, when the link is used. */
  @Prop({ type: Date, default: null })
  usedAt: Date | null;

  @Prop({ type: Date, required: true })
  createdAt: Date;
}

export const AdminPasswordResetSchema = SchemaFactory.createForClass(
  AdminPasswordResetRecord,
);

tenantScopePlugin(AdminPasswordResetSchema);

// 32 random bytes: a hash names one link. The lookup still runs inside the business of the request.
AdminPasswordResetSchema.index({ tokenHash: 1 }, { unique: true });
AdminPasswordResetSchema.index({ tenantId: 1, userId: 1 });
// TTL: MongoDB deletes the link once `expiresAt` passes (no cron).
AdminPasswordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
