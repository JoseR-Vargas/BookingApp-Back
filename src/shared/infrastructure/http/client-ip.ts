import type { Request } from 'express';

// ===== IP DEL CLIENTE =====
// Checked on Vercel preview deploys (spec 41, S2, 2026-12-17), both straight to the backend and through
// the front's `/api` rewrite: X-Forwarded-For, X-Real-IP and X-Vercel-Forwarded-For all carry only the
// visitor's address, and Vercel overwrites the values a visitor sends (1.2.3.4 in X-Forwarded-For
// arrived as the real address). With `trust proxy = 1` (main.ts) Express takes the last
// X-Forwarded-For entry as `request.ip`, which is therefore the visitor, never the proxy.

/** The visitor's IP: the key of every per-IP limit. `unknown` when Express has none. */
export function clientIp(request: Pick<Request, 'ip'>): string {
  return request.ip || 'unknown';
}
