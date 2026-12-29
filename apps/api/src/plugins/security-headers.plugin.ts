import type { FastifyInstance } from 'fastify';
import type { AppEnv } from '../config/env.js';

export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https://*.basemaps.cartocdn.com; connect-src 'self' ws: wss: https://*.basemaps.cartocdn.com; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";

export const PERMISSIONS_POLICY =
  'camera=(), microphone=(), geolocation=(self)';

export const STRICT_TRANSPORT_SECURITY = 'max-age=31536000; includeSubDomains';

export interface SecurityHeadersPluginOptions {
  env: AppEnv;
}

async function securityHeadersPluginImpl(
  app: FastifyInstance,
  opts: SecurityHeadersPluginOptions,
): Promise<void> {
  const isProduction = opts.env.NODE_ENV === 'production';

  app.addHook('onSend', async (_request, reply, payload) => {
    if (!reply.hasHeader('X-Content-Type-Options')) {
      reply.header('X-Content-Type-Options', 'nosniff');
    }
    if (!reply.hasHeader('X-Frame-Options')) {
      reply.header('X-Frame-Options', 'DENY');
    }
    if (!reply.hasHeader('Referrer-Policy')) {
      reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    }
    if (!reply.hasHeader('Permissions-Policy')) {
      reply.header('Permissions-Policy', PERMISSIONS_POLICY);
    }
    if (!reply.hasHeader('Content-Security-Policy')) {
      reply.header('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    }
    if (isProduction && !reply.hasHeader('Strict-Transport-Security')) {
      reply.header('Strict-Transport-Security', STRICT_TRANSPORT_SECURITY);
    }
    return payload;
  });
}

/**
 * Global (skip-override) Fastify plugin applying baseline CSP and security
 * headers to API, media, SPA, and error responses. HSTS is strictly gated
 * on NODE_ENV === 'production' so local HTTP development is never pinned.
 */
export const securityHeadersPlugin = Object.assign(securityHeadersPluginImpl, {
  [Symbol.for('skip-override')]: true,
});
