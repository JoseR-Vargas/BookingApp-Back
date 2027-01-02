import { DomainError } from '../../../shared/domain/domain-error';
import { PlatformBusinessReader } from '../platform-business-reader';
import { AddBusinessUseCase } from './add-business.use-case';
import { ResendBusinessInvitationUseCase } from './resend-business-invitation.use-case';
import { aTenant, buildPlatform } from '../../platform.testing';

const build = () => {
  const fakes = buildPlatform();
  const reader = new PlatformBusinessReader(
    fakes.tenants,
    fakes.subscriptions,
    fakes.usage,
    fakes.clock,
  );
  return {
    fakes,
    add: new AddBusinessUseCase(fakes.invitations, reader, fakes.audit),
    resend: new ResendBusinessInvitationUseCase(
      reader,
      fakes.invitations,
      fakes.audit,
    ),
  };
};

const draft = {
  businessName: 'Nuevo',
  adminName: 'Ana',
  email: 'ana@empresa.com',
  slug: 'nuevo',
  country: 'AR',
};

describe('AddBusinessUseCase (spec 51)', () => {
  it('invites the business and answers it as the panel sees it, with its invitation', async () => {
    const { fakes, add } = build();

    const result = await add.execute(draft);

    expect(fakes.invitations.invited).toEqual([draft]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.business).toMatchObject({
      id: 'id-nuevo',
      slug: 'nuevo',
      name: 'Nuevo',
      country: 'AR',
    });
    expect(result.value.invitation).toEqual({
      pending: true,
      expiresAt: fakes.invitations.expiresAt,
    });
    expect(result.value.invitationSent).toBe(true);
    expect(fakes.audit.entries).toEqual([
      {
        businessId: 'id-nuevo',
        action: 'add-business',
        from: null,
        to: null,
        detail: 'nuevo',
      },
    ]);
  });

  it('answers the failure of the invitation and records nothing', async () => {
    const { fakes, add } = build();
    fakes.invitations.failWith = new DomainError('conflict', 'usado');

    const result = await add.execute(draft);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toBe('usado');
    expect(fakes.audit.entries).toEqual([]);
  });
});

describe('ResendBusinessInvitationUseCase (spec 51)', () => {
  it('sends the invitation of the business again and records it', async () => {
    const { fakes, resend } = build();
    fakes.tenants.rows = [aTenant()];

    const result = await resend.execute('id-sur');

    expect(fakes.invitations.resent).toEqual([
      { id: 'id-sur', slug: 'sur', name: 'Barbería Sur' },
    ]);
    expect(result).toEqual({
      ok: true,
      value: {
        invitation: { pending: true, expiresAt: fakes.invitations.expiresAt },
        invitationSent: true,
      },
    });
    expect(fakes.audit.entries).toEqual([
      {
        businessId: 'id-sur',
        action: 'resend-invitation',
        from: null,
        to: null,
        detail: null,
      },
    ]);
  });

  it('does not find a business that does not exist', async () => {
    const { fakes, resend } = build();

    const result = await resend.execute('nadie');

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toBe('Negocio no encontrado.');
    expect(fakes.invitations.resent).toEqual([]);
  });

  it('answers the failure of the invitation and records nothing', async () => {
    const { fakes, resend } = build();
    fakes.tenants.rows = [aTenant()];
    fakes.invitations.failWith = new DomainError(
      'conflict',
      'La invitación ya fue aceptada.',
    );

    const result = await resend.execute('id-sur');

    expect(result.ok).toBe(false);
    expect(fakes.audit.entries).toEqual([]);
  });
});
