import { NewPasswordReset } from '../../domain/password-reset';
import {
  PasswordResetIssuer,
  PasswordResetRedeemer,
} from './password-reset.ports';

export interface PasswordResetRepositoryFixture {
  issuer: PasswordResetIssuer;
  redeemer: PasswordResetRedeemer;
  /** Runs `fn` as another business (a different tenant context). */
  inOtherBusiness<T>(fn: () => Promise<T>): Promise<T>;
}

const USER = '0123456789abcdef01234567';
const OTHER_USER = '0123456789abcdef01234568';
const CREATED_AT = new Date('2026-12-15T10:00:00.000Z');
const EXPIRES_AT = new Date('2026-12-15T10:30:00.000Z');
const USED_AT = new Date('2026-12-15T10:05:00.000Z');

const draft = (over: Partial<NewPasswordReset> = {}): NewPasswordReset => ({
  userId: USER,
  tokenHash: 'hash-a',
  createdAt: CREATED_AT,
  expiresAt: EXPIRES_AT,
  ...over,
});

/** Behavior every PasswordResetIssuer + PasswordResetRedeemer adapter must honor (spec 42). */
export function describePasswordResetRepositoryContract(
  name: string,
  factory: () => Promise<PasswordResetRepositoryFixture>,
): void {
  describe(`PasswordResetIssuer + PasswordResetRedeemer contract: ${name}`, () => {
    let repo: PasswordResetRepositoryFixture;

    beforeEach(async () => {
      repo = await factory();
    });

    it('stores a link unused and finds it by the hash of its token', async () => {
      await repo.issuer.create(draft());
      await expect(repo.redeemer.findByTokenHash('hash-a')).resolves.toEqual({
        id: expect.any(String) as string,
        userId: USER,
        tokenHash: 'hash-a',
        createdAt: CREATED_AT,
        expiresAt: EXPIRES_AT,
        usedAt: null,
      });
    });

    it('answers null for an unknown hash', async () => {
      await expect(repo.redeemer.findByTokenHash('nope')).resolves.toBeNull();
    });

    it('marks a link used once: the second claim loses', async () => {
      await repo.issuer.create(draft());
      const found = await repo.redeemer.findByTokenHash('hash-a');
      await expect(repo.redeemer.markUsed(found!.id, USED_AT)).resolves.toBe(
        true,
      );
      await expect(repo.redeemer.markUsed(found!.id, USED_AT)).resolves.toBe(
        false,
      );
      await expect(
        repo.redeemer.findByTokenHash('hash-a'),
      ).resolves.toMatchObject({ usedAt: USED_AT });
    });

    it('answers false when the link to mark does not exist', async () => {
      await expect(
        repo.redeemer.markUsed('0123456789abcdef0123ffff', USED_AT),
      ).resolves.toBe(false);
      await expect(repo.redeemer.markUsed('not-an-id', USED_AT)).resolves.toBe(
        false,
      );
    });

    it('invalidates every link of one account and keeps the others', async () => {
      await repo.issuer.create(draft());
      await repo.issuer.create(draft({ tokenHash: 'hash-b' }));
      await repo.issuer.create(
        draft({ tokenHash: 'hash-c', userId: OTHER_USER }),
      );

      await repo.issuer.invalidateAllOfUser(USER);

      await expect(repo.redeemer.findByTokenHash('hash-a')).resolves.toBeNull();
      await expect(repo.redeemer.findByTokenHash('hash-b')).resolves.toBeNull();
      await expect(
        repo.redeemer.findByTokenHash('hash-c'),
      ).resolves.not.toBeNull();
    });

    it('never finds, marks or invalidates the link of another business', async () => {
      await repo.issuer.create(draft());
      const found = await repo.redeemer.findByTokenHash('hash-a');

      await expect(
        repo.inOtherBusiness(() => repo.redeemer.findByTokenHash('hash-a')),
      ).resolves.toBeNull();
      await expect(
        repo.inOtherBusiness(() => repo.redeemer.markUsed(found!.id, USED_AT)),
      ).resolves.toBe(false);
      await repo.inOtherBusiness(() => repo.issuer.invalidateAllOfUser(USER));

      await expect(
        repo.redeemer.findByTokenHash('hash-a'),
      ).resolves.toMatchObject({ usedAt: null });
    });
  });
}
