// ===== RED DE LOS TESTS (spec 48) =====
// A cause of intermittent HTTP failures in the suites, outside the application. Production
// is untouched: this file only runs under jest (`setupFiles` in package.json).
import * as http from 'node:http';

// Since Node 19 the global HTTP agent keeps sockets alive. Supertest starts and closes a server
// of its own for every request to an app that is not listening; when the system hands out the same
// port again, a kept-alive socket of the closed server is reused and the request fails with
// "socket hang up". The tests open one connection per request instead.
// `globalAgent` is writable at runtime; the types mark it read-only.
(http as { globalAgent: http.Agent }).globalAgent = new http.Agent({
  keepAlive: false,
});

// Supertest also asks the system for a free port (`listen(0)`) on every request and closes the server
// after it. Two effects (spec 55): simultaneous requests to one app share the server of the first one,
// which closes it under the others (ECONNRESET), and with many suites in parallel macOS may hand the same
// port to two of them, so a request is answered by the app of another suite. An app that is not listening
// gets one server for all its requests, on a port of the range of its jest worker. It goes away with
// `app.close()`, and never keeps the process alive.
const PORTS_PER_WORKER = 500;
const FIRST_PORT =
  20000 + Number(process.env.JEST_WORKER_ID ?? 1) * PORTS_PER_WORKER;

function listenOnOwnPort(app: http.Server): void {
  const ignore = () => undefined; // a taken port is also reported by an event, later
  for (let port = FIRST_PORT; port < FIRST_PORT + PORTS_PER_WORKER; port++) {
    app.once('error', ignore);
    app.listen(port);
    if (app.address()) {
      app.off('error', ignore);
      app.unref();
      return;
    }
  }
  throw new Error(`No free port from ${FIRST_PORT} for the tests`);
}

type ServerAddress = (this: unknown, app: http.Server, path: string) => string;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { prototype } = require('supertest/lib/test') as {
  prototype: { serverAddress: ServerAddress };
};
const original: ServerAddress = prototype['serverAddress'];
prototype.serverAddress = function (app, path) {
  if (!app.address()) listenOnOwnPort(app);
  return Reflect.apply(original, this, [app, path]);
};
