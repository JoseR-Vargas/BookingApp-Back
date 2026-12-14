// ===== PUERTO: LÍMITE DE ALTAS =====
// Stops a client from creating businesses in a loop (spec 21). A key is
// usually the IP of the request. In production it counts in MongoDB (spec 41).

import { RateLimiter } from '../../../shared/application/rate-limiter.port';

/** The shared `RateLimiter` contract, under the signup's own token and limit. */
export type SignupRateLimiter = RateLimiter;

export const SIGNUP_RATE_LIMITER = Symbol('SIGNUP_RATE_LIMITER');
