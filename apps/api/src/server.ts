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
  createCalendarService,
  createPgCalendarRepository,
} from './services/calendar.service.js';
import {
  createChatService,
  createPgChatRepository,
} from './services/chat.service.js';
import { createGeminiService } from './services/gemini.service.js';
import {
  createGoalsService,
  createPgGoalsRepository,
} from './services/goals.service.js';
import { createGoogleCalendarClient } from './services/google-calendar.client.js';
import {
  createIdeasService,
  createPgIdeasRepository,
} from './services/ideas.service.js';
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
  createPgSacRepository,
  createSacService,
} from './services/sac.service.js';
import {
  createPgShowcaseRepository,
  createShowcaseService,
} from './services/showcase.service.js';
import {
  createPgTimelineRepository,
  createTimelineService,
} from './services/timeline.service.js';
import {
  createPgWidgetRepository,
  createWidgetService,
} from './services/widget.service.js';

const SESSION_CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;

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
  const showcaseRepo = createPgShowcaseRepository(db);
  const showcaseService = createShowcaseService(showcaseRepo, {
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
  const geminiService = createGeminiService({ env });
  const ideasService = createIdeasService(createPgIdeasRepository(db), {
    geminiService,
    getRegionCity: async () => (await showcaseRepo.getCoupleSettings()).regionCity,
  });
  const sacService = createSacService(createPgSacRepository(db), {
    geminiService,
    pushService,
  });
  const googleCalendarClient = createGoogleCalendarClient(env);
  const calendarService = createCalendarService(createPgCalendarRepository(db), {
    env,
    googleClient: googleCalendarClient,
    pushService,
    findAccessibleIdeaById: ideasService.findAccessibleIdeaById,
    listCounters: () => showcaseService.listCounters(false),
  });
  const goalsService = createGoalsService(createPgGoalsRepository(db));
  const widgetService = createWidgetService(createPgWidgetRepository(db), {
    showcaseService,
    chatService,
    calendarService,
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
    ideasService,
    sacService,
    calendarService,
    goalsService,
    widgetService,
    checkDb,
    webDistDir,
  });

  let sessionCleanupTimer: NodeJS.Timeout | undefined;
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    if (sessionCleanupTimer) {
      clearInterval(sessionCleanupTimer);
      sessionCleanupTimer = undefined;
    }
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

  const runSessionCleanup = () => {
    void authService.cleanupExpiredSessions().catch((err: unknown) => {
      app.log.warn({ err }, 'Expired session cleanup failed');
    });
  };
  runSessionCleanup();
  sessionCleanupTimer = setInterval(
    runSessionCleanup,
    SESSION_CLEANUP_INTERVAL_MS,
  );
  sessionCleanupTimer.unref();
}

start().catch((err: unknown) => {
  console.error('Failed to start API server:', err);
  process.exitCode = 1;
});
