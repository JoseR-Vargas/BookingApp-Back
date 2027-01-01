// Integration tests run inside a business, like a request does: the Mongoose
// plugin fails closed without one (spec 18). Jest does not carry an
// AsyncLocalStorage store from a hook into the tests, so each hook and test
// body is wrapped to run inside the business of the file.
import { TEST_TENANT_ID } from './test-tenant';

// The integration tests never send a real email: the mailer points at a closed local port and the
// credentials are blanked, so nothing leaves the machine and no quota of the developer is spent.
process.env.MAIL_FROM = '';
process.env.GMAIL_USER = '';
process.env.GMAIL_APP_PASSWORD = '';
process.env.MAIL_HOST = '127.0.0.1';
process.env.MAIL_PORT = '1';
// The confirmation of the email and the one trial per mailbox (spec 34) are off here: there is no mail to
// confirm. The tests of that rule turn it on.
process.env.EMAIL_VERIFICATION = 'off';
// The cutoff of a cancellation is judged at the business: without a zone it answers 503.
process.env.BUSINESS_TIMEZONE = 'America/Montevideo';
import { hardenMongoose } from '../infrastructure/mongo/mongoose-hardening';
import { tenantScopeStorage } from '../infrastructure/tenancy/tenant-scope.storage';

// Like production (spec 42): every integration test runs with `sanitizeFilter` on, so an operator a
// repository forgot to mark as trusted breaks here instead of in production.
hardenMongoose();

type Fn = (...args: unknown[]) => unknown;

// One business per test file: hooks and tests of a file share it.
const tenantId = TEST_TENANT_ID.toHexString();

const inBusiness = (fn: Fn): Fn =>
  function (this: unknown, ...args: unknown[]) {
    return tenantScopeStorage.run({ tenantId, slug: 'int-test' }, () =>
      fn.apply(this, args),
    );
  };

const wrap = (original: Fn): Fn =>
  Object.assign(
    (name: unknown, fn?: Fn, timeout?: unknown) =>
      typeof fn === 'function'
        ? original(name, inBusiness(fn), timeout)
        : original(name, fn, timeout),
    original,
  );

const g = globalThis as unknown as Record<string, Fn>;
for (const key of [
  'it',
  'test',
  'beforeAll',
  'beforeEach',
  'afterAll',
  'afterEach',
]) {
  const original = g[key];
  if (key === 'it' || key === 'test') {
    const wrapped = ((name: unknown, fn?: Fn, timeout?: unknown) =>
      typeof fn === 'function'
        ? original(name, inBusiness(fn), timeout)
        : original(name, fn, timeout)) as Fn & Record<string, unknown>;
    Object.assign(wrapped, original);
    g[key] = wrapped;
  } else {
    g[key] = wrap(original);
  }
}
