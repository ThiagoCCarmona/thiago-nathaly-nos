import {
  resetPasswordInputSchema,
  type CoupleUsername,
  type ResetPasswordInput,
} from '@nos/shared';
import { loadEnv } from '../config/env.js';
import { createDb } from '../db/client.js';
import { isDirectExecution } from '../lib/is-direct-execution.js';
import {
  createAuthService,
  createPgAuthRepository,
  type AuthService,
} from '../services/auth.service.js';

const USAGE =
  "Usage: npm run reset-password -- --user <thiago|nathaly> --password '<min-8-chars>'";

function readFlagValue(
  argv: string[],
  index: number,
  flag: string,
): { value: string; nextIndex: number } {
  const arg = argv[index];
  if (arg === undefined) {
    throw new Error(`Missing value for ${flag}.`);
  }
  if (arg === flag) {
    const next = argv[index + 1];
    if (next === undefined) {
      throw new Error(`Missing value for ${flag}.`);
    }
    return { value: next, nextIndex: index + 1 };
  }
  return { value: arg.slice(flag.length + 1), nextIndex: index };
}

/** Parses and validates `--user` and `--password` CLI arguments via `resetPasswordInputSchema`. */
export function parseResetPasswordArgs(argv: string[]): ResetPasswordInput {
  let rawUser: string | undefined;
  let rawPassword: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) {
      continue;
    }

    if (arg === '--user' || arg.startsWith('--user=')) {
      const parsed = readFlagValue(argv, i, '--user');
      rawUser = parsed.value;
      i = parsed.nextIndex;
      continue;
    }

    if (arg === '--password' || arg.startsWith('--password=')) {
      const parsed = readFlagValue(argv, i, '--password');
      rawPassword = parsed.value;
      i = parsed.nextIndex;
      continue;
    }

    if (/^--[a-z-]+$/i.test(arg)) {
      throw new Error(`Unknown or unexpected argument: ${arg}`);
    }
    throw new Error(
      'Unknown or unexpected positional argument. Wrap passwords containing spaces in single quotes.',
    );
  }

  if (rawUser === undefined) {
    throw new Error('Missing required --user flag.');
  }
  if (rawPassword === undefined) {
    throw new Error('Missing required --password flag.');
  }

  const validated = resetPasswordInputSchema.safeParse({
    user: rawUser,
    password: rawPassword,
  });
  if (!validated.success) {
    const details = validated.error.issues
      .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid arguments: ${details}`);
  }

  return validated.data;
}

/** Executes the password reset operation and revokes all active sessions for the target user. */
export async function runResetPasswordCli(
  argv: string[],
  authService: Pick<AuthService, 'resetPassword'>,
): Promise<{ user: CoupleUsername }> {
  const input = parseResetPasswordArgs(argv);
  await authService.resetPassword(input.user, input.password);
  return { user: input.user };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return;
  }

  const env = loadEnv();
  const { db, pool } = createDb(env.DATABASE_URL);
  try {
    const authService = createAuthService(createPgAuthRepository(db));
    const result = await runResetPasswordCli(argv, authService);
    console.log(
      `Password updated and all active sessions revoked for user "${result.user}".`,
    );
  } finally {
    await pool.end();
  }
}

if (isDirectExecution(import.meta.filename)) {
  main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${message}`);
    console.error(USAGE);
    process.exitCode = 1;
  });
}
