// ===== ORÍGENES PERMITIDOS =====
// Which websites may call the API with credentials (the session cookie of the admin). The front
// usually calls it through the proxy of its own domain (same origin), so this list is the safety
// net: the origins that may talk to the backend directly.
//
// It comes from the environment (`ALLOWED_ORIGINS`, separated by commas) so a new domain is a
// variable, not a deployment.

/** The origins of the front that may call the backend directly. */
export const DEFAULT_ALLOWED_ORIGINS = [
  // The domain of the product (the one the customers use).
  'https://www.bookingapp.lat',
  'https://bookingapp.lat',
  // The address of the deployment on Vercel, while it is the one in use.
  'https://booking-app-front-peach.vercel.app',
];

/**
 * The origins allowed in production: the ones of the environment plus the default ones. A blank
 * entry is ignored; an entry without a scheme is ignored too (it would never match).
 */
export function allowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const configured = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin !== '' && /^https?:\/\//i.test(origin));
  const all = [...DEFAULT_ALLOWED_ORIGINS, ...configured];
  return [...new Set(all)];
}
