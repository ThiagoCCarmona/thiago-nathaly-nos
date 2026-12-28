import { healthResponseSchema } from '@nos/shared';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import {
  SESSION_COOKIE_NAME,
  createAuthService,
  type AuthService,
} from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';

function makeTestApp(
  checkDb: () => Promise<boolean>,
  authService: AuthService = createAuthService(createInMemoryAuthRepository()),
) {
  const env = loadEnv({ NODE_ENV: 'test' });
  return buildApp({ env, authService, checkDb });
}

describe('GET /api/health', () => {
  it('returns 200 with db: "up" when database responds', async () => {
    const app = makeTestApp(async () => true);
    try {
      const response = await app.inject({ method: 'GET', url: '/api/health' });
      expect(response.statusCode).toBe(200);
      const body = healthResponseSchema.parse(response.json());
      expect(body.status).toBe('ok');
      expect(body.db).toBe('up');
    } finally {
      await app.close();
    }
  });

  it('returns 503 with status: "error", db: "down" when database check fails', async () => {
    const app = makeTestApp(async () => false);
    try {
      const response = await app.inject({ method: 'GET', url: '/api/health' });
      expect(response.statusCode).toBe(503);
      const body = healthResponseSchema.parse(response.json());
      expect(body.status).toBe('error');
      expect(body.db).toBe('down');
    } finally {
      await app.close();
    }
  });

  it('returns 503 with status: "error", db: "down" when database check throws', async () => {
    const app = makeTestApp(async () => {
      throw new Error('connection refused');
    });
    try {
      const response = await app.inject({ method: 'GET', url: '/api/health' });
      expect(response.statusCode).toBe(503);
      const body = healthResponseSchema.parse(response.json());
      expect(body.status).toBe('error');
      expect(body.db).toBe('down');
    } finally {
      await app.close();
    }
  });

  it('returns 503 during DB outage even when a nos_session cookie is sent and validateSession would throw', async () => {
    const authService = createAuthService(createInMemoryAuthRepository());
    const validateSpy = vi
      .spyOn(authService, 'validateSession')
      .mockRejectedValue(new Error('db unavailable'));

    const app = makeTestApp(async () => false, authService);
    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/health',
        headers: { cookie: `${SESSION_COOKIE_NAME}=stale-session-token` },
      });
      expect(response.statusCode).toBe(503);
      const body = healthResponseSchema.parse(response.json());
      expect(body.status).toBe('error');
      expect(body.db).toBe('down');
      expect(validateSpy).not.toHaveBeenCalled();
    } finally {
      await app.close();
      validateSpy.mockRestore();
    }
  });
});
