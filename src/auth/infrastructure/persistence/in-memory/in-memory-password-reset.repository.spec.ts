import { describePasswordResetRepositoryContract } from '../../../application/ports/password-reset-repository.contract';
import { tenantScopeStorage } from '../../../../shared/infrastructure/tenancy/tenant-scope.storage';
import { InMemoryPasswordResetRepository } from './in-memory-password-reset.repository';

describePasswordResetRepositoryContract('in memory', () => {
  const repo = new InMemoryPasswordResetRepository();
  return Promise.resolve({
    issuer: repo,
    redeemer: repo,
    inOtherBusiness: (fn) =>
      tenantScopeStorage.run({ tenantId: 'other', slug: 'other' }, fn),
  });
});
