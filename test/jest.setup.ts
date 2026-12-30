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
