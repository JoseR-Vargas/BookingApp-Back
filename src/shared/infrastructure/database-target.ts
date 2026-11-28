// ===== A DÓNDE SE CONECTA LA APLICACIÓN =====
// A developer machine with the `.env` of production runs destructive actions (deleting a business,
// the tests of the panel) against the real data. This tells whether the database is a remote one
// outside production, so the application can say it loudly at startup.

/** Hosts that are the developer's own machine. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0']);

export interface DatabaseTarget {
  /** The host of the connection string, without credentials; empty when it cannot be read. */
  host: string;
  /** Whether the database is on another machine. */
  remote: boolean;
}

/** The host of a MongoDB connection string, never the credentials. */
export function describeDatabaseTarget(
  uri: string | undefined,
): DatabaseTarget {
  const text = (uri ?? '').trim();
  const match = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/i.exec(text);
  if (!match) return { host: '', remote: false };
  // The first host of the list; the port is not part of the name.
  const first = match[1].split(',')[0];
  const host = first.replace(/:\d+$/, '').toLowerCase();
  return { host, remote: !LOCAL_HOSTS.has(host) };
}

/**
 * The warning to print at startup, or null when there is nothing to warn about: a remote database
 * outside production is the dangerous case (the `.env` of production on a developer machine).
 */
export function remoteDatabaseWarning(
  uri: string | undefined,
  nodeEnv: string | undefined,
): string | null {
  if ((nodeEnv ?? '').trim() === 'production') return null;
  const target = describeDatabaseTarget(uri);
  if (!target.remote) return null;
  return (
    `⚠️  Esta aplicación NO está en producción pero está conectada a una base REMOTA (${target.host}). ` +
    'Lo que borres acá se borra de verdad. Para trabajar en local usá `npm run start:local`.'
  );
}
