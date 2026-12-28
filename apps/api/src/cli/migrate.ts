import { loadEnv } from '../config/env.js';
import { runMigrations } from '../db/migrate.js';
import { isDirectExecution } from '../lib/is-direct-execution.js';

if (isDirectExecution(import.meta.filename)) {
  const env = loadEnv();
  runMigrations(env.DATABASE_URL)
    .then(() => {
      console.log('Database migrations applied successfully.');
    })
    .catch((err: unknown) => {
      console.error('Failed to run database migrations:', err);
      process.exitCode = 1;
    });
}
