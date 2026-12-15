// ===== LÍMITE DE PEDIDOS DE ENLACE =====
// At most 3 links per normalized email every hour (spec 42), whether the account exists or not. It
// is the shared `RateLimiter` port under its own token; in production it counts in MongoDB.

/** 3 requests per email every hour. */
export const PASSWORD_FORGOT_LIMIT = { max: 3, windowMs: 60 * 60_000 };

/** The limiter of `POST /admin/password/forgot`. */
export const PASSWORD_FORGOT_LIMITER = Symbol('PASSWORD_FORGOT_LIMITER');
