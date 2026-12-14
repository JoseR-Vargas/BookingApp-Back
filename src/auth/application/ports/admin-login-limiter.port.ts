// ===== LÍMITE DEL LOGIN DE ADMIN =====
// The failed logins of an email (spec 41): at most 5 every 15 minutes, counted on the normalized
// email, whether the account exists or not. It is the shared `RateLimiter` port under its own token.

/** 5 failed attempts per email every 15 minutes. */
export const ADMIN_LOGIN_EMAIL_LIMIT = { max: 5, windowMs: 15 * 60_000 };

/** The limiter of the failed admin logins per email. */
export const ADMIN_LOGIN_EMAIL_LIMITER = Symbol('ADMIN_LOGIN_EMAIL_LIMITER');
