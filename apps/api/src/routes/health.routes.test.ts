import { healthResponseSchema } from '@nos/shared';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { createAuthService } from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';

function makeTestApp(checkDb: () => Promise<boolean>) {
  const env = loadEnv({ NODE_ENV: 'test' });
  const authService = createAuthService(createInMemoryAuthRepository());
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
});
