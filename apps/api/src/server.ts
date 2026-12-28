import path from 'node:path';
import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDb } from './db/client.js';
import {
  createAuthService,
  createPgAuthRepository,
} from './services/auth.service.js';
import {
  createAvatarService,
  createPgAvatarRepository,
} from './services/avatar.service.js';
import {
  createChatService,
  createPgChatRepository,
} from './services/chat.service.js';
import {
  createLocationService,
  createPgLocationRepository,
} from './services/location.service.js';
import {
  createMediaService,
  createPgMediaRepository,
} from './services/media.service.js';
import {
  createPgPostsRepository,
  createPostsService,
} from './services/posts.service.js';
import {
  createPgPushRepository,
  createPushService,
} from './services/push.service.js';
import { createRealtimeHub } from './services/realtime.hub.js';
import {
  createPgShowcaseRepository,
  createShowcaseService,
} from './services/showcase.service.js';
import {
  createPgTimelineRepository,
  createTimelineService,
} from './services/timeline.service.js';

async function start(): Promise<void> {
  const env = loadEnv();
  const { db, pool } = createDb(env.DATABASE_URL);
  const authService = createAuthService(createPgAuthRepository(db));
  const mediaRepo = createPgMediaRepository(db);
  const mediaService = createMediaService(mediaRepo, {
    uploadDir: env.UPLOAD_DIR,
  });
  const postsService = createPostsService(
    createPgPostsRepository(db),
    mediaRepo,
  );
  const timelineService = createTimelineService(
    createPgTimelineRepository(db),
    mediaRepo,
  );
  const showcaseService = createShowcaseService(createPgShowcaseRepository(db), {
    mediaRepo,
    postsService,
    timelineService,
  });
  const avatarService = createAvatarService(
    createPgAvatarRepository(db),
    mediaRepo,
  );
  const realtimeHub = createRealtimeHub();
  const pushService = createPushService(createPgPushRepository(db), {
    env,
    realtimeHub,
  });
  const chatService = createChatService(createPgChatRepository(db), {
    mediaRepo,
    realtimeHub,
    pushService,
  });
  const locationService = createLocationService(createPgLocationRepository(db), {
    env,
    realtimeHub,
    pushService,
  });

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

  const app = buildApp({
    env,
    authService,
    mediaService,
    postsService,
    timelineService,
    showcaseService,
    avatarService,
    realtimeHub,
    pushService,
    chatService,
    locationService,
    checkDb,
    webDistDir,
  });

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
