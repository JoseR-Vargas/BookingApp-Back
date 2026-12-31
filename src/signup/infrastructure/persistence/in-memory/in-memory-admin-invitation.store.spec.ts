import { describeAdminInvitationStoreContract } from '../../../application/ports/admin-invitation-store.contract';
import { tenantScopeStorage } from '../../../../shared/infrastructure/tenancy/tenant-scope.storage';
import { InMemoryAdminInvitationStore } from './in-memory-admin-invitation.store';

describeAdminInvitationStoreContract('in memory', () => {
  const store = new InMemoryAdminInvitationStore();
  return Promise.resolve({
    store,
    inOtherBusiness: (fn) =>
      tenantScopeStorage.run({ tenantId: 'other', slug: 'other' }, fn),
  });
});
