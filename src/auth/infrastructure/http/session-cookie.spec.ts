import { isSecureRequest, sessionCookieOptions } from './session-cookie';

describe('sessionCookieOptions', () => {
  it('is HttpOnly, Lax and of the whole site', () => {
    const options = sessionCookieOptions(undefined, false);
    expect(options.httpOnly).toBe(true);
    expect(options.sameSite).toBe('lax');
    expect(options.path).toBe('/');
    expect(options.secure).toBe(false);
  });

  it('is Secure when the request came through HTTPS', () => {
    expect(sessionCookieOptions(undefined, true).secure).toBe(true);
  });

  it('puts the expiration when there is one', () => {
    const expires = new Date('2030-01-01T00:00:00.000Z');
    expect(sessionCookieOptions(expires, true).expires).toBe(expires);
  });
});

describe('isSecureRequest', () => {
  it('knows the request is secure when Express says so', () => {
    expect(isSecureRequest({ secure: true })).toBe(true);
  });

  // Behind a proxy (Vercel) the application sees HTTP: the header says how the browser connected.
  it('knows the request is secure when the proxy says the browser used HTTPS', () => {
    expect(isSecureRequest({ headers: { 'x-forwarded-proto': 'https' } })).toBe(
      true,
    );
    expect(
      isSecureRequest({ headers: { 'x-forwarded-proto': 'https, http' } }),
    ).toBe(true);
    expect(isSecureRequest({ headers: { 'x-forwarded-proto': 'http' } })).toBe(
      false,
    );
  });

  it('says no when nothing says so', () => {
    expect(isSecureRequest({})).toBe(false);
    expect(isSecureRequest({ headers: {} })).toBe(false);
  });
});
