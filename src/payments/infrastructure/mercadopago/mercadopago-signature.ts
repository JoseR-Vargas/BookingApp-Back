// ===== MERCADO PAGO: WEBHOOK SIGNATURE =====
// Mercado Pago signs every notification: header `x-signature: ts=<time>,v1=<hex>`. The signed
// message ("manifest") is built from the data id of the query string, the `x-request-id` header and
// the `ts`, each one only when present:
//
//   id:<data.id lowercase>;request-id:<x-request-id>;ts:<ts>;
//
// and `v1` is the hex HMAC-SHA256 of that manifest with the secret of the application.
// Source: https://www.mercadopago.com.uy/developers/es/docs/your-integrations/notifications/webhooks
import { createHmac, timingSafeEqual } from 'node:crypto';

/** A notification older (or newer) than this is refused, so a captured one cannot be replayed later. */
export const DEFAULT_SIGNATURE_TOLERANCE_MS = 10 * 60 * 1000;

export interface SignatureInput {
  secret: string;
  /** The `x-signature` header. */
  signatureHeader: string | undefined;
  requestId: string | undefined;
  dataId: string | undefined;
  nowMs: number;
  toleranceMs?: number;
}

/** `ts` and `v1` of the header, or null when it has not that shape. */
export function parseSignatureHeader(
  header: string,
): { ts: string; v1: string } | null {
  let ts: string | undefined;
  let v1: string | undefined;
  for (const part of header.split(',')) {
    const at = part.indexOf('=');
    if (at < 0) continue;
    const key = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    if (key === 'ts') ts = value;
    else if (key === 'v1') v1 = value;
  }
  return ts && v1 ? { ts, v1 } : null;
}

/** The message that was signed. A value that is not there is left out. */
export function buildManifest(parts: {
  dataId?: string;
  requestId?: string;
  ts: string;
}): string {
  let manifest = '';
  if (parts.dataId) manifest += `id:${parts.dataId.toLowerCase()};`;
  if (parts.requestId) manifest += `request-id:${parts.requestId};`;
  manifest += `ts:${parts.ts};`;
  return manifest;
}

/** `ts` as milliseconds: the docs say milliseconds, their example is in seconds, so both work. */
function toMillis(ts: string): number | null {
  if (!/^\d+$/.test(ts)) return null;
  const value = Number(ts);
  return value < 1e12 ? value * 1000 : value;
}

/** Whether the notification really comes from Mercado Pago and is recent. Never throws. */
export function verifyMercadoPagoSignature(input: SignatureInput): boolean {
  if (!input.secret || !input.signatureHeader) return false;
  const parsed = parseSignatureHeader(input.signatureHeader);
  if (!parsed || !/^[0-9a-f]+$/i.test(parsed.v1)) return false;
  const sentAt = toMillis(parsed.ts);
  if (sentAt === null) return false;
  const tolerance = input.toleranceMs ?? DEFAULT_SIGNATURE_TOLERANCE_MS;
  if (Math.abs(input.nowMs - sentAt) > tolerance) return false;

  const manifest = buildManifest({
    dataId: input.dataId,
    requestId: input.requestId,
    ts: parsed.ts,
  });
  const expected = createHmac('sha256', input.secret)
    .update(manifest)
    .digest('hex');
  const given = parsed.v1.toLowerCase();
  if (given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

/** Test helper: the header Mercado Pago would send. */
export function signMercadoPagoWebhook(input: {
  secret: string;
  requestId?: string;
  dataId?: string;
  ts: string;
}): string {
  const manifest = buildManifest(input);
  const v1 = createHmac('sha256', input.secret).update(manifest).digest('hex');
  return `ts=${input.ts},v1=${v1}`;
}
