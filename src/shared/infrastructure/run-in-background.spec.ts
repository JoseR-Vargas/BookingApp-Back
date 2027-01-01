import { runInBackground } from './run-in-background';

const CONTEXT = Symbol.for('@vercel/request-context');
const globals = globalThis as unknown as Record<symbol, unknown>;

describe('runInBackground', () => {
  const savedVercel = process.env.VERCEL;
  const pending = new Promise<void>(() => undefined);

  afterEach(() => {
    delete globals[CONTEXT];
    if (savedVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = savedVercel;
  });

  it('registers the task with Vercel and does not wait for it', async () => {
    process.env.VERCEL = '1';
    const waitUntil = jest.fn();
    globals[CONTEXT] = { get: () => ({ waitUntil }) };
    await runInBackground(pending);
    expect(waitUntil).toHaveBeenCalledWith(pending);
  });

  it('waits for the task on Vercel when it cannot be registered', async () => {
    process.env.VERCEL = '1';
    let finish = () => undefined as void;
    let answered = false;
    const running = runInBackground(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    ).then(() => {
      answered = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(answered).toBe(false);
    finish();
    await running;
    expect(answered).toBe(true);
  });

  it('does not wait in a process that stays alive', async () => {
    delete process.env.VERCEL;
    await expect(runInBackground(pending)).resolves.toBeUndefined();
  });
});
