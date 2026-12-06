import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  EmailVerification,
  EmailVerificationStore,
} from '../../../application/ports/email-verification-store.port';
import { TrialEmailRegistry } from '../../../application/ports/trial-email-registry.port';
import { EmailVerificationRecord, TrialEmailRecord } from './signup.entities';

const DUPLICATE_KEY = 11000;

/** The mailboxes that took a trial (`trial_emails`). */
@Injectable()
export class MongoTrialEmailRegistry implements TrialEmailRegistry {
  constructor(
    @InjectModel(TrialEmailRecord.name)
    private readonly model: Model<TrialEmailRecord>,
  ) {}

  async claim(canonicalEmail: string, tenantSlug: string): Promise<boolean> {
    try {
      await this.model.create({
        canonicalEmail,
        firstTenantSlug: tenantSlug,
        claimedAt: new Date(),
      });
      return true;
    } catch (error) {
      if ((error as { code?: number }).code === DUPLICATE_KEY) return false;
      throw error;
    }
  }

  async release(canonicalEmail: string): Promise<void> {
    await this.model.deleteOne({ canonicalEmail }).exec();
  }

  async has(canonicalEmail: string): Promise<boolean> {
    return (await this.model.exists({ canonicalEmail })) !== null;
  }
}

/** The links of confirmation (`email_verifications`, TTL on `expiresAt`). */
@Injectable()
export class MongoEmailVerificationStore implements EmailVerificationStore {
  constructor(
    @InjectModel(EmailVerificationRecord.name)
    private readonly model: Model<EmailVerificationRecord>,
  ) {}

  async save(verification: EmailVerification): Promise<void> {
    await this.model
      .replaceOne({ tenantSlug: verification.tenantSlug }, verification, {
        upsert: true,
      })
      .exec();
  }

  async findByTokenHash(tokenHash: string): Promise<EmailVerification | null> {
    const found = await this.model
      .findOne({ tokenHash })
      .lean<EmailVerificationRecord>()
      .exec();
    return found
      ? {
          tenantSlug: found.tenantSlug,
          tokenHash: found.tokenHash,
          expiresAt: new Date(found.expiresAt),
        }
      : null;
  }

  async deleteFor(tenantSlug: string): Promise<void> {
    await this.model.deleteOne({ tenantSlug }).exec();
  }
}
