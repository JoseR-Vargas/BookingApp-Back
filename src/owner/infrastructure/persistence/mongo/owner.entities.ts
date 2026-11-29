import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

// The owner belongs to the platform, so these collections carry no `tenantId`
// and use no tenant scope plugin (spec 27).

/** The owner account. Private to this folder. */
@Schema({ collection: 'owner_users', versionKey: false })
export class OwnerUserRecord {
  /** Lowercase and unique in the installation. */
  @Prop({ type: String, required: true })
  email: string;

  /** Never leaves the backend. */
  @Prop({ type: String, required: true })
  passwordHash: string;

  @Prop({ type: Date, required: true })
  createdAt: Date;
}

export const OwnerUserSchema = SchemaFactory.createForClass(OwnerUserRecord);
OwnerUserSchema.index({ email: 1 }, { unique: true });

/** A session of the owner. Private to this folder. */
@Schema({ collection: 'owner_sessions', versionKey: false })
export class OwnerSessionRecord {
  @Prop({ type: Types.ObjectId, required: true })
  ownerId: Types.ObjectId;

  /** SHA-256 of the token. The plain token is never stored. */
  @Prop({ type: String, required: true })
  tokenHash: string;

  @Prop({ type: Date, required: true })
  createdAt: Date;

  @Prop({ type: Date, required: true })
  expiresAt: Date;
}

export const OwnerSessionSchema =
  SchemaFactory.createForClass(OwnerSessionRecord);
OwnerSessionSchema.index({ tokenHash: 1 }, { unique: true });
// TTL: MongoDB deletes the session when `expiresAt` passes.
OwnerSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
