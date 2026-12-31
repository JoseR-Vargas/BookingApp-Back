import {
  AdminInvitation,
  INVITATION_TTL_MS,
  invitationStatusOf,
  isInvitationUsable,
  newAdminInvitation,
} from './admin-invitation';

const NOW = new Date('2026-12-30T10:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

const anInvitation = (
  over: Partial<AdminInvitation> = {},
): AdminInvitation => ({
  id: 'inv-1',
  adminUserId: 'user-1',
  tokenHash: 'hash-1',
  createdAt: NOW,
  expiresAt: new Date(NOW.getTime() + INVITATION_TTL_MS),
  usedAt: null,
  revokedAt: null,
  ...over,
});

describe('the invitation of the admin of a business (spec 51)', () => {
  it('lasts 7 days from its creation', () => {
    expect(INVITATION_TTL_MS).toBe(7 * DAY);
    expect(newAdminInvitation('user-1', 'hash-1', NOW)).toEqual({
      adminUserId: 'user-1',
      tokenHash: 'hash-1',
      createdAt: NOW,
      expiresAt: new Date('2027-01-06T10:00:00.000Z'),
    });
  });

  describe('isInvitationUsable', () => {
    it('serves while unused, not revoked and before it expires', () => {
      expect(isInvitationUsable(anInvitation(), NOW)).toBe(true);
      expect(
        isInvitationUsable(
          anInvitation(),
          new Date(NOW.getTime() + 7 * DAY - 1),
        ),
      ).toBe(true);
    });

    it('never serves once used, revoked or expired', () => {
      expect(isInvitationUsable(anInvitation({ usedAt: NOW }), NOW)).toBe(
        false,
      );
      expect(isInvitationUsable(anInvitation({ revokedAt: NOW }), NOW)).toBe(
        false,
      );
      expect(
        isInvitationUsable(anInvitation(), new Date(NOW.getTime() + 7 * DAY)),
      ).toBe(false);
    });
  });

  describe('invitationStatusOf', () => {
    it('is not pending for a business that was never invited', () => {
      expect(invitationStatusOf([])).toEqual({
        pending: false,
        expiresAt: null,
      });
    });

    it('is pending until the latest link that was not revoked expires', () => {
      const old = anInvitation({
        id: 'old',
        createdAt: new Date(NOW.getTime() - DAY),
        expiresAt: new Date(NOW.getTime() + 6 * DAY),
        revokedAt: NOW,
      });
      const latest = anInvitation({ id: 'latest' });
      expect(invitationStatusOf([latest, old])).toEqual({
        pending: true,
        expiresAt: latest.expiresAt,
      });
    });

    it('stays pending with its date once the link expired: the owner sends another', () => {
      const expired = anInvitation({ expiresAt: new Date(NOW.getTime() - 1) });
      expect(invitationStatusOf([expired])).toEqual({
        pending: true,
        expiresAt: expired.expiresAt,
      });
    });

    it('is not pending once one link was accepted', () => {
      expect(
        invitationStatusOf([anInvitation({ usedAt: NOW }), anInvitation()]),
      ).toEqual({ pending: false, expiresAt: null });
    });
  });
});
