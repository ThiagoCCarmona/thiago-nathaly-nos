import Fastify, { type FastifyInstance } from 'fastify';
import type { AppEnv } from './config/env.js';
import { authPlugin } from './plugins/auth.plugin.js';
import { authRoutes } from './routes/auth.routes.js';
import { healthRoutes } from './routes/health.routes.js';
import { mediaRoutes } from './routes/media.routes.js';
import { spaRoutes } from './routes/spa.routes.js';
import { wellKnownRoutes } from './routes/well-known.routes.js';
import type { AuthService } from './services/auth.service.js';
import type { MediaService } from './services/media.service.js';

export interface BuildAppOptions {
  env: AppEnv;
  authService: AuthService;
  mediaService?: MediaService;
  checkDb: () => Promise<boolean>;
  webDistDir?: string;
  rateLimit?: {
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
  app.register(wellKnownRoutes, { env: opts.env });
  app.register(spaRoutes, {
    env: opts.env,
    webDistDir: opts.webDistDir,
  });

  return app;
}
