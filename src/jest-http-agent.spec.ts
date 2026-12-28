import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * The second intermittent failure of spec 48 ("socket hang up"). Since Node 19
 * the global HTTP agent keeps sockets alive. Supertest starts and closes a
 * server of its own for every request to an app that is not listening; when
 * the system hands out the same port again, the agent reuses a socket the old
 * server already closed and the request fails. The suites therefore run with an
 * agent that opens a connection per request (`test/jest.setup.ts`).
 */
describe('the HTTP client of the test suites', () => {
  const server = createServer((req, res) => {
    req.resume();
    req.on('end', () => res.end('ok'));
  });
  const listen = (port: number) =>
    new Promise<number>((resolve) =>
      server.listen(port, () =>
        resolve((server.address() as AddressInfo).port),
      ),
    );
  const close = () => new Promise((resolve) => server.close(resolve));
  const post = (port: number) =>
    new Promise<string>((resolve) => {
      const req = httpRequest({ port, method: 'POST', path: '/' }, (res) => {
        res.resume();
        res.on('end', () => resolve(`status ${res.statusCode}`));
      });
      req.on('error', (error) => resolve(`error ${error.message}`));
      req.end('{}');
    });

  afterEach(async () => {
    if (server.listening) await close();
  });

  it('reaches a server that reopened on the port of a closed one, as supertest does', async () => {
    const port = await listen(0);
    expect(await post(port)).toBe('status 200');
    await close();
    await listen(port);
    expect(await post(port)).toBe('status 200');
  });
});
