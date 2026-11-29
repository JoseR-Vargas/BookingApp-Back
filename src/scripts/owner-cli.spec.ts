import { OwnerUser } from '../owner/domain/owner-user';
import { OwnerEmailTakenError } from '../owner/domain/owner.errors';
import { err, ok } from '../shared/domain/result';
import {
  OWNER_CREATE_USAGE,
  OwnerCreateDeps,
  createOwnerAccount,
} from './owner-cli';

const owner: OwnerUser = {
  id: 'o1',
  email: 'owner@example.com',
  createdAt: new Date('2026-11-28T00:00:00.000Z'),
};

describe('owner:create', () => {
  const deps = (over: Partial<OwnerCreateDeps> = {}): OwnerCreateDeps => ({
    askPassword: () => Promise.resolve('a-long-owner-password'),
    createOwner: () => Promise.resolve(ok(owner)),
    ...over,
  });

  it('creates the owner with the typed password and says where to sign in', async () => {
    const createOwner = jest.fn(() => Promise.resolve(ok(owner)));
    const result = await createOwnerAccount(
      { email: 'owner@example.com' },
      deps({ createOwner }),
    );
    expect(createOwner).toHaveBeenCalledWith({
      email: 'owner@example.com',
      password: 'a-long-owner-password',
    });
    expect(result.code).toBe(0);
    expect(result.message).toContain('/owner');
    expect(result.message).not.toContain('a-long-owner-password');
  });

  it('prints the usage without asking for a password when the email is missing', async () => {
    const askPassword = jest.fn(() => Promise.resolve('x'));
    const result = await createOwnerAccount({}, deps({ askPassword }));
    expect(result).toEqual({ code: 1, message: OWNER_CREATE_USAGE });
    expect(askPassword).not.toHaveBeenCalled();
  });

  it('rejects an email that already has an account', async () => {
    const result = await createOwnerAccount(
      { email: 'owner@example.com' },
      deps({
        createOwner: () => Promise.resolve(err(new OwnerEmailTakenError())),
      }),
    );
    expect(result.code).toBe(1);
    expect(result.message).toContain('Ya existe');
  });
});
