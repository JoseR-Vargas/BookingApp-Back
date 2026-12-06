import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, Clock } from '../../shared/application/clock.port';
import { TenantAccessGate } from '../../tenancy/application/ports/tenant-access-gate.port';
import { Tenant } from '../../tenancy/domain/tenant';
import {
  SUBSCRIPTION_READER,
  SubscriptionReader,
} from '../application/ports/subscription.repository';
import { tenantAccessOf } from '../domain/tenant-access.rules';

/** How long the answer for a business is remembered: it saves a query per request. */
export const ACCESS_CACHE_MS = 30_000;

/**
 * Answers the tenancy's question with the trial and the subscription of the business (spec 32). It
 * runs inside the scope of the business, so the subscription reader reads the right one. A payment
 * reaches the public side within `ACCESS_CACHE_MS`.
 */
@Injectable()
export class SubscriptionTenantAccessGate implements TenantAccessGate {
  private readonly remembered = new Map<
    string,
    { open: boolean; until: number }
  >();

  constructor(
    @Inject(SUBSCRIPTION_READER)
    private readonly subscriptions: SubscriptionReader,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async isOpen(tenant: Tenant): Promise<boolean> {
    const now = this.clock.now();
    // The state of the email is part of the key: confirming it must open the business at once, not
    // after the answer that said "closed" is forgotten (spec 34).
    const key = `${tenant.id}:${tenant.emailVerifiedAt === null ? 'pending' : 'confirmed'}`;
    const known = this.remembered.get(key);
    if (known && known.until > now.getTime()) return known.open;
    const subscription = await this.subscriptions.find();
    const open = tenantAccessOf(tenant, subscription, now) === 'open';
    this.remembered.set(key, {
      open,
      until: now.getTime() + ACCESS_CACHE_MS,
    });
    return open;
  }
}
