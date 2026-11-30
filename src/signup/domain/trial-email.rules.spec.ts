import { canonicalEmail, isDisposableEmail } from './trial-email.rules';

describe('canonicalEmail (spec 34)', () => {
  it('lowercases and trims', () => {
    expect(canonicalEmail('  A@Empresa.COM ')).toBe('a@empresa.com');
  });

  it('removes the dots and the +alias of a Gmail address', () => {
    expect(canonicalEmail('Ana.Perez+a@gmail.com')).toBe('anaperez@gmail.com');
    expect(canonicalEmail('anaperez@gmail.com')).toBe('anaperez@gmail.com');
    expect(canonicalEmail('a.n.a.perez+promo2@GMAIL.com')).toBe(
      'anaperez@gmail.com',
    );
  });

  it('treats googlemail.com as gmail.com', () => {
    expect(canonicalEmail('ana.perez@googlemail.com')).toBe(
      'anaperez@gmail.com',
    );
  });

  it('keeps the dots of other providers (they can be different people there)', () => {
    expect(canonicalEmail('ana.perez@empresa.com')).toBe(
      'ana.perez@empresa.com',
    );
  });

  it('removes the +alias of other providers too: it is the same mailbox almost everywhere', () => {
    expect(canonicalEmail('ana+x@empresa.com')).toBe('ana@empresa.com');
  });

  it('does not break on a string that is not an address', () => {
    expect(canonicalEmail('not-an-email')).toBe('not-an-email');
  });
});

describe('isDisposableEmail', () => {
  it.each([
    'a@mailinator.com',
    'a@10minutemail.com',
    'A@GUERRILLAMAIL.COM',
    'x@yopmail.com',
  ])('knows %s is disposable', (email) =>
    expect(isDisposableEmail(email)).toBe(true),
  );

  it.each(['a@gmail.com', 'a@empresa.com.uy', 'a@hotmail.com'])(
    'accepts %s',
    (email) => expect(isDisposableEmail(email)).toBe(false),
  );
});
