import { TenantService } from '../tenant.service';
import { GetEmailStatusUseCase } from './get-email-status.use-case';
import { ok, err } from '../../../shared/domain/result';
import { TenantNotFound } from '../../domain/tenant.errors';

const build = (resolved: unknown) =>
  new GetEmailStatusUseCase(
    { resolve: () => Promise.resolve(resolved) } as unknown as TenantService,
    { current: () => ({ id: 't', slug: 'sur' }) },
  );

describe('GetEmailStatusUseCase (spec 34)', () => {
  it('is not verified while the business waits for the confirmation', async () => {
    expect(await build(ok({ emailVerifiedAt: null })).execute()).toEqual({
      ok: true,
      value: { verified: false, requiresCard: false },
    });
  });

  it('is verified once confirmed, and for a business created before the confirmation existed', async () => {
    expect(await build(ok({ emailVerifiedAt: new Date() })).execute()).toEqual({
      ok: true,
      value: { verified: true, requiresCard: false },
    });
    expect(await build(ok({})).execute()).toEqual({
      ok: true,
      value: { verified: true, requiresCard: false },
    });
  });

  it('passes on the failure of a business that cannot be resolved', async () => {
    const result = await build(err(new TenantNotFound())).execute();
    expect(result.ok).toBe(false);
  });

  it('says the business was born with the trial with a card (spec 35)', async () => {
    expect(await build(ok({ requiresCard: true })).execute()).toEqual({
      ok: true,
      value: { verified: true, requiresCard: true },
    });
  });
});
