import path from 'node:path';
import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDb } from './db/client.js';
import {
  createAuthService,
  createPgAuthRepository,
} from './services/auth.service.js';

async function start(): Promise<void> {
  const env = loadEnv();
  const { db, pool } = createDb(env.DATABASE_URL);
  const authService = createAuthService(createPgAuthRepository(db));

  // From apps/api/dist/server.js (or apps/api/src/server.ts), ../../web/dist resolves to apps/web/dist.
  const webDistDir =
    process.env.WEB_DIST_DIR?.trim() ||
    path.resolve(import.meta.dirname, '../../web/dist');

  const checkDb = async (): Promise<boolean> => {
    try {
      await pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  };

  const app = buildApp({ env, authService, checkDb, webDistDir });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    app.log.info(`Received ${signal}, shutting down gracefully...`);
    try {
      await app.close();
    } finally {
      await pool.end();
    }
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  await app.listen({ port: env.PORT, host: '0.0.0.0' });
}

start().catch((err: unknown) => {
  console.error('Failed to start API server:', err);
  process.exitCode = 1;
});
