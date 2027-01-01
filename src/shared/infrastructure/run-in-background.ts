// ===== TAREAS DESPUÉS DE LA RESPUESTA =====

/** What Vercel offers to each request (the same lookup `@vercel/functions` does). */
type VercelContext = { waitUntil?: (task: Promise<unknown>) => void };
const VERCEL_CONTEXT = Symbol.for('@vercel/request-context');

const vercelContext = (): VercelContext | undefined =>
  (globalThis as { [VERCEL_CONTEXT]?: { get?: () => VercelContext } })[
    VERCEL_CONTEXT
  ]?.get?.();

/**
 * Runs a task without making the answer wait for it. The task must handle its
 * own errors.
 *
 * Vercel freezes the function once it answers, so the task is registered with
 * `waitUntil`. Without it there, the task is awaited: slower, but never lost.
 * Anywhere else the process stays alive and finishes it.
 */
export async function runInBackground(task: Promise<void>): Promise<void> {
  const context = vercelContext();
  if (context?.waitUntil) {
    context.waitUntil(task);
    return;
  }
  if (process.env.VERCEL === '1') await task;
}
