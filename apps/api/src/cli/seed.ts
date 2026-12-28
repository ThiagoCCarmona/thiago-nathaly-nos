import { COUPLE_USERNAMES, type CoupleUsername } from '@nos/shared';
import { loadEnv, type AppEnv } from '../config/env.js';
import { createDb, type AppDatabase } from '../db/client.js';
import { coupleSettings } from '../db/schema.js';
import { isDirectExecution } from '../lib/is-direct-execution.js';
import {
  createAuthService,
  createPgAuthRepository,
  type AuthRepository,
  type AuthService,
} from '../services/auth.service.js';
import {
  createAvatarService,
  createPgAvatarRepository,
} from '../services/avatar.service.js';
import { createPgMediaRepository } from '../services/media.service.js';
import {
  createPgPushRepository,
  createPushService,
} from '../services/push.service.js';

const SEED_ENV_VAR_NAMES: Record<CoupleUsername, string> = {
  thiago: 'SEED_THIAGO_PASSWORD',
  nathaly: 'SEED_NATHALY_PASSWORD',
};

/**
 * Idempotently seeds couple user accounts (when absent), the singleton `couple_settings` row,
 * the built-in Neon Suave preset avatar frames, and default quick-send notification presets.
 * Fails clearly if a user does not exist yet and its corresponding seed password is missing.
 */
export async function seedCoupleDatabase(deps: {
  env: Pick<AppEnv, 'SEED_THIAGO_PASSWORD' | 'SEED_NATHALY_PASSWORD'>;
  repo: Pick<AuthRepository, 'findUserByUsername'>;
  authService: Pick<AuthService, 'seedCoupleUsers'>;
  ensureCoupleSettings: () => Promise<void>;
  seedPresetFrames: () => Promise<void>;
  seedQuickNotifications: () => Promise<void>;
}): Promise<{ created: CoupleUsername[] }> {
  const passwordByUser: Record<CoupleUsername, string | undefined> = {
    thiago: deps.env.SEED_THIAGO_PASSWORD,
    nathaly: deps.env.SEED_NATHALY_PASSWORD,
  };

  const missingVars: string[] = [];
  for (const username of COUPLE_USERNAMES) {
    const existing = await deps.repo.findUserByUsername(username);
    if (!existing && !passwordByUser[username]) {
      missingVars.push(SEED_ENV_VAR_NAMES[username]);
    }
  }

  if (missingVars.length > 0) {
    throw new Error(
      `Missing required environment variable(s) to seed initial user(s): ${missingVars.join(', ')}`,
    );
  }

  const { created } = await deps.authService.seedCoupleUsers({
    thiago: passwordByUser.thiago ?? '',
    nathaly: passwordByUser.nathaly ?? '',
  });

  await deps.ensureCoupleSettings();
  await deps.seedPresetFrames();
  await deps.seedQuickNotifications();
  return { created };
}

async function insertSingletonCoupleSettings(db: AppDatabase): Promise<void> {
  await db
    .insert(coupleSettings)
    .values({ id: 1 })
    .onConflictDoNothing({ target: coupleSettings.id });
}

async function main(): Promise<void> {
  const env = loadEnv();
  const { db, pool } = createDb(env.DATABASE_URL);
  try {
    const repo = createPgAuthRepository(db);
    const authService = createAuthService(repo);
    const mediaRepo = createPgMediaRepository(db);
    const avatarService = createAvatarService(
      createPgAvatarRepository(db),
      mediaRepo,
    );
    const pushService = createPushService(createPgPushRepository(db), { env });
    const { created } = await seedCoupleDatabase({
      env,
      repo,
      authService,
      ensureCoupleSettings: () => insertSingletonCoupleSettings(db),
      seedPresetFrames: () => avatarService.seedPresetFrames(),
      seedQuickNotifications: () => pushService.seedDefaultPresets(),
    });
    const createdLabel =
      created.length > 0 ? created.join(', ') : 'none (already seeded)';
    console.log(
      `Seed completed. Created users: ${createdLabel}. Singleton couple_settings (id=1), preset avatar frames, and default quick notifications ensured.`,
    );
  } finally {
    await pool.end();
  }
}

if (isDirectExecution(import.meta.filename)) {
  main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Failed to seed database: ${message}`);
    process.exitCode = 1;
  });
}
