import websocket from '@fastify/websocket';
import { APP_DOMAIN } from '@nos/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import type { AppEnv } from './config/env.js';
import { authPlugin } from './plugins/auth.plugin.js';
import { securityHeadersPlugin } from './plugins/security-headers.plugin.js';
import { authRoutes } from './routes/auth.routes.js';
import { avatarRoutes } from './routes/avatar.routes.js';
import { calendarRoutes } from './routes/calendar.routes.js';
import { chatRoutes } from './routes/chat.routes.js';
import { goalsRoutes } from './routes/goals.routes.js';
import { healthRoutes } from './routes/health.routes.js';
import { ideasRoutes } from './routes/ideas.routes.js';
import { locationRoutes } from './routes/location.routes.js';
import { mediaRoutes } from './routes/media.routes.js';
import { postsRoutes } from './routes/posts.routes.js';
import { pushRoutes } from './routes/push.routes.js';
import { sacRoutes } from './routes/sac.routes.js';
import { showcaseRoutes } from './routes/showcase.routes.js';
import { spaRoutes } from './routes/spa.routes.js';
import { timelineRoutes } from './routes/timeline.routes.js';
import { wellKnownRoutes } from './routes/well-known.routes.js';
import { widgetRoutes } from './routes/widget.routes.js';
import { wsRoutes } from './routes/ws.routes.js';
import type { AuthService } from './services/auth.service.js';
import type { AvatarService } from './services/avatar.service.js';
import type { CalendarService } from './services/calendar.service.js';
import type { ChatService } from './services/chat.service.js';
import type { GoalsService } from './services/goals.service.js';
import type { IdeasService } from './services/ideas.service.js';
import type { LocationService } from './services/location.service.js';
import type { MediaService } from './services/media.service.js';
import type { PostsService } from './services/posts.service.js';
import type { PushService } from './services/push.service.js';
import type { RealtimeHub } from './services/realtime.hub.js';
import type { SacService } from './services/sac.service.js';
import type { ShowcaseService } from './services/showcase.service.js';
import type { TimelineService } from './services/timeline.service.js';
import type { WidgetService } from './services/widget.service.js';

export interface BuildAppOptions {
  env: AppEnv;
  authService: AuthService;
  mediaService?: MediaService;
  postsService?: PostsService;
  timelineService?: TimelineService;
  showcaseService?: ShowcaseService;
  avatarService?: AvatarService;
  realtimeHub?: RealtimeHub;
  pushService?: PushService;
  chatService?: ChatService;
  locationService?: LocationService;
  ideasService?: IdeasService;
  sacService?: SacService;
  calendarService?: CalendarService;
  goalsService?: GoalsService;
  widgetService?: WidgetService;
  checkDb: () => Promise<boolean>;
  webDistDir?: string;
  rateLimit?: {
    max: number;
    timeWindow: string | number;
  };
  likeRateLimit?: {
    max: number;
    timeWindow: string | number;
  };
  pushRateLimit?: {
    max: number;
    timeWindow: string | number;
  };
  owntracksRateLimit?: {
    max: number;
    timeWindow: string | number;
  };
  ideasGenerateRateLimit?: {
    max: number;
    timeWindow: string | number;
  };
  sacAiRateLimit?: {
    max: number;
    timeWindow: string | number;
  };
  logger?: boolean;
  trustProxy?:
    | boolean
    | string
    | string[]
    | ((address: string, hop: number) => boolean);
}

/** Builds the Fastify application with auth, health, assetlinks, and optional SPA fallback. */
export function buildApp(opts: BuildAppOptions): FastifyInstance {
  const app = Fastify({
    logger: opts.logger ?? opts.env.NODE_ENV !== 'test',
    trustProxy:
      opts.trustProxy ??
      (opts.env.NODE_ENV === 'production'
        ? ['loopback', 'uniquelocal']
        : false),
  });

  app.register(securityHeadersPlugin, {
    env: opts.env,
  });
  app.register(authPlugin, {
    env: opts.env,
    authService: opts.authService,
  });
  app.register(healthRoutes, { checkDb: opts.checkDb });
  app.register(authRoutes, {
    env: opts.env,
    authService: opts.authService,
    rateLimit: opts.rateLimit,
  });
  if (opts.mediaService) {
    app.register(mediaRoutes, {
      mediaService: opts.mediaService,
    });
  }
  if (opts.postsService) {
    app.register(postsRoutes, {
      env: opts.env,
      postsService: opts.postsService,
      rateLimit: opts.likeRateLimit,
    });
  }
  if (opts.timelineService) {
    app.register(timelineRoutes, {
      timelineService: opts.timelineService,
    });
  }
  const showcaseService = opts.showcaseService;
  if (showcaseService) {
    app.register(showcaseRoutes, {
      showcaseService,
    });
  }
  if (opts.avatarService) {
    app.register(avatarRoutes, {
      avatarService: opts.avatarService,
    });
  }
  if (opts.realtimeHub) {
    app.register(websocket, {
      options: {
        maxPayload: 16 * 1024,
      },
    });
    app.register(wsRoutes, {
      env: opts.env,
      authService: opts.authService,
      realtimeHub: opts.realtimeHub,
    });
  }
  if (opts.pushService) {
    app.register(pushRoutes, {
      pushService: opts.pushService,
      rateLimit: opts.pushRateLimit,
    });
  }
  if (opts.chatService) {
    app.register(chatRoutes, {
      chatService: opts.chatService,
    });
  }
  if (opts.locationService) {
    app.register(locationRoutes, {
      locationService: opts.locationService,
      owntracksRateLimit: opts.owntracksRateLimit,
    });
  }
  if (opts.ideasService) {
    app.register(ideasRoutes, {
      ideasService: opts.ideasService,
      generateRateLimit: opts.ideasGenerateRateLimit,
    });
  }
  if (opts.sacService) {
    app.register(sacRoutes, {
      sacService: opts.sacService,
      aiRateLimit: opts.sacAiRateLimit,
    });
  }
  if (opts.calendarService) {
    app.register(calendarRoutes, {
      calendarService: opts.calendarService,
    });
  }
  if (opts.goalsService) {
    app.register(goalsRoutes, {
      goalsService: opts.goalsService,
    });
  }
  if (opts.widgetService) {
    app.register(widgetRoutes, {
      widgetService: opts.widgetService,
    });
  }
  app.register(wellKnownRoutes, { env: opts.env });
  const getPublicOgMeta = showcaseService
    ? async () => {
        const settings = await showcaseService.getCoupleSettings();
        return {
          description: settings.publicSubtitle,
          imageUrl: settings.publicCoverMediaId
            ? `https://${APP_DOMAIN}/api/media/${settings.publicCoverMediaId}`
            : null,
        };
      }
    : undefined;
  app.register(spaRoutes, {
    env: opts.env,
    webDistDir: opts.webDistDir,
    getPublicOgMeta,
  });

  return app;
}
