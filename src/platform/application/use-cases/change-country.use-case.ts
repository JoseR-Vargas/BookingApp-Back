// The owner of the system corrects the country of a business (spec 60). The
// amounts of a booking are read in the currency of its business, so a business
// with any booking, cancelled ones included, keeps its country.

import { Inject, Injectable } from '@nestjs/common';
import { isCountry } from '../../../shared/domain/country';
import { Result, err, ok } from '../../../shared/domain/result';
import {
  TENANT_BOOKING_COUNTER,
  TenantBookingCounter,
} from '../../../tenancy/application/ports/tenant-booking-counter.port';
import {
  TENANT_CACHE_INVALIDATOR,
  TenantCacheInvalidator,
} from '../../../tenancy/application/ports/tenant-cache.port';
import {
  TENANT_LIFECYCLE_WRITER,
  TenantLifecycleWriter,
} from '../../../tenancy/application/ports/tenant-lifecycle.port';
import { CountryNotAvailable } from '../../../tenancy/domain/tenant.errors';
import { PlatformBusiness, findBusiness } from '../../domain/platform-business';
import {
  CountryLockedByBookings,
  PlatformBusinessNotFound,
} from '../../domain/platform.errors';
import { PlatformBusinessReader } from '../platform-business-reader';
import { PLATFORM_AUDIT, PlatformAudit } from '../ports/platform-audit.port';

@Injectable()
export class ChangeCountryUseCase {
  constructor(
    private readonly reader: PlatformBusinessReader,
    @Inject(TENANT_BOOKING_COUNTER)
    private readonly bookings: TenantBookingCounter,
    @Inject(TENANT_LIFECYCLE_WRITER)
    private readonly writer: TenantLifecycleWriter,
    @Inject(TENANT_CACHE_INVALIDATOR)
    private readonly cache: TenantCacheInvalidator,
    @Inject(PLATFORM_AUDIT) private readonly audit: PlatformAudit,
  ) {}

  async execute(
    id: string,
    country: unknown,
  ): Promise<Result<PlatformBusiness>> {
    if (!isCountry(country)) return err(new CountryNotAvailable());
    const business = findBusiness(await this.reader.list(), id);
    if (!business) return err(new PlatformBusinessNotFound());
    if (business.country === country) return ok(business);
    if ((await this.bookings.count(business.id)) > 0) {
      return err(new CountryLockedByBookings());
    }

    await this.writer.setCountry(business.id, country);
    this.cache.invalidate(business.slug);
    await this.audit.record({
      businessId: business.id,
      action: 'change-country',
      from: business.country,
      to: country,
      detail: null,
    });
    return ok({ ...business, country });
  }
}
