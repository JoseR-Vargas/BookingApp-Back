import {
  HttpPort,
  HttpRequest,
  HttpResponse,
} from '../../application/ports/http.port';
import { PaymentGatewayError } from '../../domain/gateway.types';

/** A gateway that does not answer in 10 seconds is treated as down. */
export const DEFAULT_HTTP_TIMEOUT_MS = 10_000;

/** The real HTTP adapter: `fetch` with a timeout. It never logs headers (they carry the token). */
export class FetchHttpClient implements HttpPort {
  constructor(private readonly timeoutMs = DEFAULT_HTTP_TIMEOUT_MS) {}

  async request(request: HttpRequest): Promise<HttpResponse> {
    try {
      const response = await fetch(request.url, {
        method: request.method,
        headers: {
          'Content-Type': 'application/json',
          ...request.headers,
        },
        body:
          request.body === undefined ? undefined : JSON.stringify(request.body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      const text = await response.text();
      let body: unknown = null;
      try {
        body = text ? (JSON.parse(text) as unknown) : null;
      } catch {
        body = null;
      }
      return { status: response.status, body };
    } catch {
      // The cause may carry the URL or a header: say only what happened.
      throw new PaymentGatewayError('The payment gateway did not answer.');
    }
  }
}
