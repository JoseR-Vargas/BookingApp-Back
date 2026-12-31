import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { tenantScopePlugin } from '../../../../shared/infrastructure/mongo/tenant-scope.plugin';

/** A link that lets the admin of a new business choose its password (spec 51). Private to this folder. */
@Schema({ collection: 'admin_invitations', versionKey: false })
export class AdminInvitationRecord {
  /** The business of the account (spec 18): its links never serve another one. */
  @Prop({ type: Types.ObjectId, required: false, index: true })
  tenantId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  adminUserId: Types.ObjectId;

  /** SHA-256 (hex) of the token. The plain token is never stored. */
  @Prop({ type: String, required: true })
  tokenHash: string;

  @Prop({ type: Date, required: true })
  expiresAt: Date;

  /** Set once, when the admin accepts the link. */
  @Prop({ type: Date, default: null })
  usedAt: Date | null;

  /** Set when "Reenviar invitación" replaces the link. */
  @Prop({ type: Date, default: null })
  revokedAt: Date | null;

  @Prop({ type: Date, required: true })
  createdAt: Date;
}

export const AdminInvitationSchema = SchemaFactory.createForClass(
  AdminInvitationRecord,
);

tenantScopePlugin(AdminInvitationSchema);

// 32 random bytes: a hash names one link. The lookup still runs inside the business of the request.
AdminInvitationSchema.index({ tokenHash: 1 }, { unique: true });
AdminInvitationSchema.index({ tenantId: 1, adminUserId: 1 });
// No TTL: an expired link still says "Invitación pendiente" to the owner of the system until he sends
// another one.
