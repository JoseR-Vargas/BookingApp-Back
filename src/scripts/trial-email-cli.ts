// ===== TRIAL EMAIL COMMAND LINE =====
// `npm run trial-email:release -- --email <email>` gives a mailbox its trial back (spec 35). Only whoever
// runs the server can do it: the registry is closed on purpose, so a customer cannot free a mailbox
// to take the trial again. It is for the owner of the system to test with the same mailbox.

import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import {
  TRIAL_EMAIL_REGISTRY,
  TrialEmailRegistry,
} from '../signup/application/ports/trial-email-registry.port';
import { canonicalEmail } from '../signup/domain/trial-email.rules';
import { parseArgs } from './tenant-cli';

export const TRIAL_EMAIL_RELEASE_USAGE =
  'Usage: trial-email:release -- --email <email>';

export type TrialEmailReleaseDeps = Pick<TrialEmailRegistry, 'has' | 'release'>;

/** Frees the mailbox. Answers the exit code and the line to print. */
export async function releaseTrialEmail(
  args: Record<string, string | true>,
  deps: TrialEmailReleaseDeps,
): Promise<{ code: number; message: string }> {
  const { email } = args;
  if (typeof email !== 'string' || !email.includes('@')) {
    return { code: 1, message: TRIAL_EMAIL_RELEASE_USAGE };
  }
  const canonical = canonicalEmail(email);
  if (!(await deps.has(canonical))) {
    return {
      code: 1,
      message: `El correo "${canonical}" no tenía la prueba tomada: no hay nada que liberar.`,
    };
  }
  await deps.release(canonical);
  return {
    code: 0,
    message: `Listo: "${canonical}" puede volver a usar la prueba gratis.`,
  };
}

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2);
  if (command !== 'release') {
    console.error('Unknown command. Use "release".');
    return 1;
  }
  const args = parseArgs(rest);
  if (typeof args.email !== 'string') {
    console.error(TRIAL_EMAIL_RELEASE_USAGE);
    return 1;
  }
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error'],
  });
  try {
    const { code, message } = await releaseTrialEmail(
      args,
      app.get<TrialEmailRegistry>(TRIAL_EMAIL_REGISTRY),
    );
    (code === 0 ? console.log : console.error)(message);
    return code;
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error);
      process.exit(1);
    },
  );
}
