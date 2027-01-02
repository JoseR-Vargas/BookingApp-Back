import { NewTenant } from '../../../domain/tenant';
import { TenantRecord } from './tenant.entity';
import { toNewTenantRecord, toTenant } from './tenant.mapper';

const newTenant: NewTenant = {
  slug: 'sur',
  name: 'Sur',
  country: 'AR',
  status: 'active',
  isDefault: false,
  createdAt: new Date('2027-01-01T10:00:00Z'),
  trialEndsAt: null,
  bookingQuota: null,
  storageQuotaBytes: null,
  storageUsedBytes: 0,
  storageMeasuredAt: null,
};

const stored = (record: Partial<TenantRecord>): TenantRecord =>
  ({ _id: 'an-id', ...record }) as unknown as TenantRecord;

describe('tenant mapper: country', () => {
  it('keeps the country through the store', () => {
    const record = toNewTenantRecord(newTenant);
    expect(record.country).toBe('AR');
    expect(toTenant(stored(record)).country).toBe('AR');
  });

  it('reads a business stored without country as one of Uruguay', () => {
    const old = { ...toNewTenantRecord(newTenant), country: undefined };
    expect(toTenant(stored(old)).country).toBe('UY');
  });
});
