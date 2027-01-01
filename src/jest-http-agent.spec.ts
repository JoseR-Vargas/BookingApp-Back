import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as request from 'supertest';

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

  // Spec 55: a port given by the system may belong to the suite of another worker.
  it('answers simultaneous requests from one server, on a port of this worker', async () => {
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => request(server).post('/').send({})),
    );
    expect(answers.map(({ status }) => status)).toEqual(Array(20).fill(200));
    const first = 20000 + Number(process.env.JEST_WORKER_ID) * 500;
    const { port } = server.address() as AddressInfo;
    expect(port).toBeGreaterThanOrEqual(first);
    expect(port).toBeLessThan(first + 500);
  });
});
