// ===== PAYMENTS: HTTP PORT =====
// The only way an adapter talks to a gateway over the network. The real one uses `fetch`; the
// tests pass a fake, so no adapter is ever tested against the real API.

export interface HttpRequest {
  method: 'GET' | 'POST' | 'PUT';
  url: string;
  headers: Record<string, string>;
  /** Sent as JSON. */
  body?: unknown;
}

export interface HttpResponse {
  status: number;
  /** The parsed JSON body, or null when it was empty or not JSON. */
  body: unknown;
}

export interface HttpPort {
  /** Rejects on a network failure or a timeout; a 4xx/5xx is a normal response. */
  request(request: HttpRequest): Promise<HttpResponse>;
}
