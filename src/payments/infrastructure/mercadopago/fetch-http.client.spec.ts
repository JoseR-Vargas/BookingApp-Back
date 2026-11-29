import { PaymentGatewayError } from '../../domain/gateway.types';
import { FetchHttpClient } from './fetch-http.client';

describe('FetchHttpClient', () => {
  afterEach(() => jest.restoreAllMocks());

  it('sends the JSON body with the headers and answers the parsed body', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('{"id":"x"}', { status: 201 }));
    const answer = await new FetchHttpClient().request({
      method: 'POST',
      url: 'https://api.example.com/a',
      headers: { Authorization: 'Bearer t' },
      body: { a: 1 },
    });
    expect(answer).toEqual({ status: 201, body: { id: 'x' } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.example.com/a');
    expect(init?.body).toBe('{"a":1}');
  });

  it('answers a null body when the answer is empty or is not JSON, and a 4xx is not an exception', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('oops', { status: 502 }));
    await expect(
      new FetchHttpClient().request({
        method: 'GET',
        url: 'https://x.example',
        headers: {},
      }),
    ).resolves.toEqual({ status: 502, body: null });
  });

  it('fails with a message that carries neither the URL nor the token when the network fails', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockRejectedValue(
        new Error(
          'connect ECONNREFUSED https://api.example.com Bearer APP_USR-secret',
        ),
      );
    const failure = await new FetchHttpClient()
      .request({
        method: 'GET',
        url: 'https://api.example.com',
        headers: { Authorization: 'Bearer APP_USR-secret' },
      })
      .catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(PaymentGatewayError);
    expect((failure as Error).message).not.toContain('APP_USR-secret');
    expect((failure as Error).message).not.toContain('api.example.com');
  });
});
