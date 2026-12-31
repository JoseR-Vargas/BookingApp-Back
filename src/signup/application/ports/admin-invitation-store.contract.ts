import { NewAdminInvitation } from '../../domain/admin-invitation';
import { AdminInvitationStore } from './admin-invitation-store.port';

export interface AdminInvitationStoreFixture {
  store: AdminInvitationStore;
  /** Runs `fn` as another business (a different tenant context). */
  inOtherBusiness<T>(fn: () => Promise<T>): Promise<T>;
}

const USER = '0123456789abcdef01234567';
const OTHER_USER = '0123456789abcdef01234568';
const CREATED_AT = new Date('2026-12-30T10:00:00.000Z');
const LATER = new Date('2026-12-31T10:00:00.000Z');
const EXPIRES_AT = new Date('2027-01-06T10:00:00.000Z');
const USED_AT = new Date('2026-12-30T11:00:00.000Z');

const draft = (over: Partial<NewAdminInvitation> = {}): NewAdminInvitation => ({
  adminUserId: USER,
  tokenHash: 'hash-a',
  createdAt: CREATED_AT,
  expiresAt: EXPIRES_AT,
  ...over,
});

/** Behavior every AdminInvitationStore adapter must honor (spec 51). */
export function describeAdminInvitationStoreContract(
  name: string,
  factory: () => Promise<AdminInvitationStoreFixture>,
): void {
  describe(`AdminInvitationStore contract: ${name}`, () => {
    let repo: AdminInvitationStoreFixture;

    beforeEach(async () => {
      repo = await factory();
    });

    it('stores a link unused and not revoked, and finds it by the hash of its token', async () => {
      await repo.store.create(draft());
      await expect(repo.store.findByTokenHash('hash-a')).resolves.toEqual({
        id: expect.any(String) as string,
        adminUserId: USER,
        tokenHash: 'hash-a',
        createdAt: CREATED_AT,
        expiresAt: EXPIRES_AT,
        usedAt: null,
        revokedAt: null,
      });
    });

    it('answers null for an unknown hash and an empty list for a business never invited', async () => {
      await expect(repo.store.findByTokenHash('nope')).resolves.toBeNull();
      await expect(repo.store.list()).resolves.toEqual([]);
    });

    it('marks a link used once: the second claim loses', async () => {
      await repo.store.create(draft());
      const found = await repo.store.findByTokenHash('hash-a');
      await expect(repo.store.markUsed(found!.id, USED_AT)).resolves.toBe(true);
      await expect(repo.store.markUsed(found!.id, USED_AT)).resolves.toBe(
        false,
      );
      await expect(repo.store.findByTokenHash('hash-a')).resolves.toMatchObject(
        { usedAt: USED_AT },
      );
    });

    it('answers false when the link to mark does not exist', async () => {
      await expect(
        repo.store.markUsed('0123456789abcdef0123ffff', USED_AT),
      ).resolves.toBe(false);
      await expect(repo.store.markUsed('not-an-id', USED_AT)).resolves.toBe(
        false,
      );
    });

    it('revokes the unused links of one account only, and a revoked link cannot be marked used', async () => {
      await repo.store.create(draft());
      await repo.store.create(draft({ tokenHash: 'hash-b' }));
      await repo.store.create(
        draft({ tokenHash: 'hash-c', adminUserId: OTHER_USER }),
      );
      await repo.store.revokeAllOfUser(USER, LATER);
      await expect(repo.store.findByTokenHash('hash-a')).resolves.toMatchObject(
        { revokedAt: LATER, usedAt: null },
      );
      await expect(repo.store.findByTokenHash('hash-b')).resolves.toMatchObject(
        { revokedAt: LATER },
      );
      await expect(repo.store.findByTokenHash('hash-c')).resolves.toMatchObject(
        { revokedAt: null },
      );
      const revoked = await repo.store.findByTokenHash('hash-a');
      await expect(repo.store.markUsed(revoked!.id, USED_AT)).resolves.toBe(
        false,
      );
    });

    it('keeps a used link as used when the account is revoked later', async () => {
      await repo.store.create(draft());
      const found = await repo.store.findByTokenHash('hash-a');
      await repo.store.markUsed(found!.id, USED_AT);
      await repo.store.revokeAllOfUser(USER, LATER);
      await expect(repo.store.findByTokenHash('hash-a')).resolves.toMatchObject(
        { usedAt: USED_AT, revokedAt: null },
      );
    });

    it('lists the links of the business newest first', async () => {
      await repo.store.create(draft());
      await repo.store.create(draft({ tokenHash: 'hash-b', createdAt: LATER }));
      const all = await repo.store.list();
      expect(all.map((invitation) => invitation.tokenHash)).toEqual([
        'hash-b',
        'hash-a',
      ]);
    });

    it('never finds, lists, marks or revokes the link of another business', async () => {
      await repo.store.create(draft());
      const found = await repo.store.findByTokenHash('hash-a');
      await expect(
        repo.inOtherBusiness(() => repo.store.findByTokenHash('hash-a')),
      ).resolves.toBeNull();
      await expect(
        repo.inOtherBusiness(() => repo.store.list()),
      ).resolves.toEqual([]);
      await expect(
        repo.inOtherBusiness(() => repo.store.markUsed(found!.id, USED_AT)),
      ).resolves.toBe(false);
      await repo.inOtherBusiness(() => repo.store.revokeAllOfUser(USER, LATER));
      await expect(repo.store.findByTokenHash('hash-a')).resolves.toMatchObject(
        { usedAt: null, revokedAt: null },
      );
    });
  });
}
