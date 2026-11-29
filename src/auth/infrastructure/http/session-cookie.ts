import type { CookieOptions } from 'express';

/** The cookie that carries the opaque session token. */
export const SESSION_COOKIE = 'admin_session';

/** The value of the cookie `name` inside a `Cookie` header, if any. */
export function readCookie(
  header: string | string[] | undefined,
  name: string,
): string | undefined {
  if (typeof header !== 'string') return undefined;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) {
      const value = rest.join('=');
      try {
        return value ? decodeURIComponent(value) : undefined;
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** The session token inside a `Cookie` header, if any. */
export function readSessionToken(
  header: string | string[] | undefined,
): string | undefined {
  return readCookie(header, SESSION_COOKIE);
}

/**
 * `HttpOnly; SameSite=Lax`, and `Secure` when the request came through HTTPS.
 *
 * The `Secure` flag follows the request, not the environment: behind a proxy
 * (Vercel) the application sees HTTP but the browser saw HTTPS, and a cookie
 * without `Secure` could travel in clear. The environment is only the fallback
 * for the local development (where the browser would reject a `Secure` cookie
 * on http://localhost).
 */
export const sessionCookieOptions = (
  expires?: Date,
  secure: boolean = process.env.NODE_ENV === 'production',
): CookieOptions => ({
  httpOnly: true,
  sameSite: 'lax',
  secure,
  path: '/',
  ...(expires ? { expires } : {}),
});

/**
 * Whether the request of the visitor came through HTTPS. Behind a proxy the
 * header says so; the app trusts it because `trust proxy` is on (see main.ts).
 */
export function isSecureRequest(request: {
  secure?: boolean;
  headers?: Record<string, string | string[] | undefined>;
}): boolean {
  if (request.secure) return true;
  const proto = request.headers?.['x-forwarded-proto'];
  const value = Array.isArray(proto) ? proto[0] : proto;
  return typeof value === 'string' && value.split(',')[0].trim() === 'https';
}
