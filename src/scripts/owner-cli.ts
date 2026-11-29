// ===== OWNER COMMAND LINE =====
// `npm run owner:create -- --email <email>` creates the account of the owner of
// the platform (spec 27); it asks for the password on the terminal, so it never
// lands in the shell history. Running it again with an email that exists
// fails: to reset a password, delete the account in the database first.

import { NestFactory } from '@nestjs/core';
import * as readline from 'node:readline';
import { AppModule } from '../app.module';
import { OwnerUser } from '../owner/domain/owner-user';
import { CreateOwnerUseCase } from '../owner/application/use-cases/create-owner.use-case';
import { Result } from '../shared/domain/result';
import { parseArgs } from './tenant-cli';

export const OWNER_CREATE_USAGE = 'Usage: owner:create -- --email <email>';

export interface OwnerCreateDeps {
  askPassword(): Promise<string>;
  createOwner(draft: {
    email: string;
    password: string;
  }): Promise<Result<OwnerUser>>;
}

/** Creates the owner account. Answers the exit code and the line to print. */
export async function createOwnerAccount(
  args: Record<string, string | true>,
  deps: OwnerCreateDeps,
): Promise<{ code: number; message: string }> {
  const { email } = args;
  if (typeof email !== 'string') {
    return { code: 1, message: OWNER_CREATE_USAGE };
  }
  const password = await deps.askPassword();
  const created = await deps.createOwner({ email, password });
  if (!created.ok) return { code: 1, message: created.error.message };
  return {
    code: 0,
    message: `Owner ${created.value.email} created. Sign in at /owner.`,
  };
}

/** Reads one line from the terminal without echoing it. */
function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    type Writable = { _writeToOutput: (text: string) => void };
    const writable = rl as unknown as Writable;
    const original = writable._writeToOutput;
    process.stdout.write(question);
    // Everything typed after the question is hidden.
    writable._writeToOutput = () => undefined;
    rl.question('', (answer) => {
      writable._writeToOutput = original;
      process.stdout.write('\n');
      rl.close();
      resolve(answer);
    });
  });
}

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2);
  if (command !== 'create') {
    console.error('Unknown command. Use "create".');
    return 1;
  }
  const args = parseArgs(rest);
  if (typeof args.email !== 'string') {
    console.error(OWNER_CREATE_USAGE);
    return 1;
  }
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error'],
  });
  try {
    const owners = app.get(CreateOwnerUseCase);
    const { code, message } = await createOwnerAccount(args, {
      askPassword: () => askHidden('Password (10 to 128 characters): '),
      createOwner: (draft) => owners.execute(draft),
    });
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
