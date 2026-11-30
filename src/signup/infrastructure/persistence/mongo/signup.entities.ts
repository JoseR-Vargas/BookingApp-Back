import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

// Neither collection belongs to a business: the mailbox of a deleted business stays taken (spec 34),
// and the link is looked up before any business is in force. No tenant scope plugin.

/** A mailbox that took its trial. */
@Schema({ collection: 'trial_emails', versionKey: false })
export class TrialEmailRecord {
  /** The mailbox as `canonicalEmail` writes it; unique. */
  @Prop({ type: String, required: true })
  canonicalEmail: string;

  /** The first business that took the trial with it (for the owner to read, never for the rule). */
  @Prop({ type: String, required: true })
  firstTenantSlug: string;

  @Prop({ type: Date, required: true })
  claimedAt: Date;
}

export const TrialEmailSchema = SchemaFactory.createForClass(TrialEmailRecord);
TrialEmailSchema.index({ canonicalEmail: 1 }, { unique: true });

/** The link of confirmation of a business: its token hash, never the token. */
@Schema({ collection: 'email_verifications', versionKey: false })
export class EmailVerificationRecord {
  @Prop({ type: String, required: true })
  tenantSlug: string;

  @Prop({ type: String, required: true })
  tokenHash: string;

  @Prop({ type: Date, required: true })
  expiresAt: Date;
}

export const EmailVerificationSchema = SchemaFactory.createForClass(
  EmailVerificationRecord,
);
// One link per business: a new one replaces the old one.
EmailVerificationSchema.index({ tenantSlug: 1 }, { unique: true });
EmailVerificationSchema.index({ tokenHash: 1 }, { unique: true });
// TTL: MongoDB deletes the link when it expires.
EmailVerificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
