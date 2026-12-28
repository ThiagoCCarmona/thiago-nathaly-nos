import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import {
  SESSION_COOKIE_NAME,
  createAuthService,
} from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

function extractSessionCookie(setCookieHeader: string | string[] | undefined): string {
  const cookies = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const sessionHeader = cookies.find((header) =>
    header.startsWith(`${SESSION_COOKIE_NAME}=`),
  );
  if (!sessionHeader) {
    throw new Error(`Missing ${SESSION_COOKIE_NAME} Set-Cookie header`);
  }
  return sessionHeader;
}

function cookiePair(setCookieHeader: string): string {
  return setCookieHeader.split(';')[0] ?? setCookieHeader;
}

async function setupApp(overrides: {
  env?: NodeJS.ProcessEnv;
  webDistDir?: string;
  now?: () => Date;
  rateLimit?: { max: number; timeWindow: string | number };
} = {}) {
  const env = loadEnv({ NODE_ENV: 'test', ...overrides.env });
  const repo = createInMemoryAuthRepository();
  const authService = createAuthService(repo, { now: overrides.now });
  await authService.seedCoupleUsers({
    thiago: 'thiago-strong-password',
    nathaly: 'nathaly-strong-password',
  });
  const app = buildApp({
    env,
    authService,
    checkDb: async () => true,
    webDistDir: overrides.webDistDir,
    rateLimit: overrides.rateLimit,
    logger: false,
  });
  return { app, env, authService, repo };
}

describe('Auth, well-known, and SPA routes', () => {
  it('POST /api/auth/login sets HttpOnly SameSite=Lax cookie and GET /api/auth/me returns user', async () => {
    const { app } = await setupApp();
    try {
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username: 'thiago', password: 'thiago-strong-password' },
      });
      expect(loginRes.statusCode).toBe(200);
      expect(loginRes.json()).toEqual({
        user: expect.objectContaining({
          username: 'thiago',
          displayName: 'Thiago',
        }),
      });

      const setCookie = extractSessionCookie(loginRes.headers['set-cookie']);
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/SameSite=Lax/i);
      expect(setCookie).toMatch(/Path=\//i);
      expect(setCookie).toMatch(/Max-Age=2592000/i);
      expect(setCookie).not.toMatch(/;\s*Secure/i);

      const meRes = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { cookie: cookiePair(setCookie) },
      });
      expect(meRes.statusCode).toBe(200);
      expect(meRes.json().user.username).toBe('thiago');
    } finally {
      await app.close();
    }
  });

  it('POST /api/auth/login sets Secure attribute on cookie in production', async () => {
    const { app } = await setupApp({
      env: {
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://nos:nos@db:5432/nos',
        SESSION_SECRET: 's'.repeat(32),
        ENCRYPTION_KEY: 'e'.repeat(32),
      },
    });
    try {
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username: 'nathaly', password: 'nathaly-strong-password' },
      });
      expect(loginRes.statusCode).toBe(200);
      const setCookie = extractSessionCookie(loginRes.headers['set-cookie']);
      expect(setCookie).toMatch(/;\s*Secure/i);
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/SameSite=Lax/i);
    } finally {
      await app.close();
    }
  });

  it('GET /api/auth/me returns 401 for missing, tampered, or logged-out cookie', async () => {
    const { app } = await setupApp();
    try {
      const missingRes = await app.inject({ method: 'GET', url: '/api/auth/me' });
      expect(missingRes.statusCode).toBe(401);

      const tamperedRes = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { cookie: `${SESSION_COOKIE_NAME}=not-a-real-session-token` },
      });
      expect(tamperedRes.statusCode).toBe(401);

      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username: 'thiago', password: 'thiago-strong-password' },
      });
      const cookie = cookiePair(extractSessionCookie(loginRes.headers['set-cookie']));

      const logoutRes = await app.inject({
        method: 'POST',
        url: '/api/auth/logout',
        headers: { cookie },
      });
      expect(logoutRes.statusCode).toBe(200);
      const clearedCookie = extractSessionCookie(logoutRes.headers['set-cookie']);
      expect(clearedCookie).toMatch(/Max-Age=0|Expires=/i);

      const afterLogoutRes = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { cookie },
      });
      expect(afterLogoutRes.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('GET /api/auth/me returns 401 for an expired session cookie after 30 days', async () => {
    let nowMs = Date.parse('2026-01-01T00:00:00.000Z');
    const { app } = await setupApp({ now: () => new Date(nowMs) });
    try {
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username: 'thiago', password: 'thiago-strong-password' },
      });
      expect(loginRes.statusCode).toBe(200);
      const cookie = cookiePair(extractSessionCookie(loginRes.headers['set-cookie']));

      nowMs += 31 * 24 * 60 * 60 * 1000;
      const expiredRes = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { cookie },
      });
      expect(expiredRes.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('POST /api/auth/login ignores spoofed X-Forwarded-For from non-proxy peer in production', async () => {
    const { app } = await setupApp({
      env: {
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://nos:nos@db:5432/nos',
        SESSION_SECRET: 's'.repeat(32),
        ENCRYPTION_KEY: 'e'.repeat(32),
      },
    });
    try {
      for (let i = 0; i < 5; i += 1) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/auth/login',
          remoteAddress: '203.0.113.50',
          headers: { 'x-forwarded-for': `198.51.100.${i + 1}` },
          payload: { username: 'thiago', password: 'wrong-password' },
        });
        expect(res.statusCode).toBe(401);
      }

      const blockedRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: '203.0.113.50',
        headers: { 'x-forwarded-for': '198.51.100.99' },
        payload: { username: 'thiago', password: 'wrong-password' },
      });
      expect(blockedRes.statusCode).toBe(429);

      // Private proxy peer (e.g., Traefik on Docker network) is trusted for client IP.
      const proxiedRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: '172.18.0.5',
        headers: { 'x-forwarded-for': '198.51.100.200' },
        payload: { username: 'thiago', password: 'thiago-strong-password' },
      });
      expect(proxiedRes.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it('POST /api/auth/login returns identical 401 "Usuário ou senha inválidos" for unknown user and wrong password', async () => {
    const { app } = await setupApp();
    try {
      const unknownRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username: 'stranger', password: 'wrong-password' },
      });
      const wrongPassRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username: 'thiago', password: 'wrong-password' },
      });

      expect(unknownRes.statusCode).toBe(401);
      expect(wrongPassRes.statusCode).toBe(401);
      expect(unknownRes.json()).toEqual({ error: 'Usuário ou senha inválidos' });
      expect(wrongPassRes.json()).toEqual(unknownRes.json());
    } finally {
      await app.close();
    }
  });

  it('POST /api/auth/login returns 429 Too Many Requests after 5 failed attempts from same IP', async () => {
    const { app } = await setupApp();
    try {
      for (let i = 0; i < 5; i += 1) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/auth/login',
          remoteAddress: '203.0.113.10',
          payload: { username: 'thiago', password: 'wrong-password' },
        });
        expect(res.statusCode).toBe(401);
      }

      const blockedRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: '203.0.113.10',
        payload: { username: 'thiago', password: 'wrong-password' },
      });
      expect(blockedRes.statusCode).toBe(429);

      // Different IP is unaffected
      const otherIpRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: '203.0.113.11',
        payload: { username: 'thiago', password: 'thiago-strong-password' },
      });
      expect(otherIpRes.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it('POST /api/auth/register and POST /api/auth/forgot-password return 404', async () => {
    const { app } = await setupApp();
    try {
      const registerRes = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'other', password: 'password123' },
      });
      expect(registerRes.statusCode).toBe(404);

      const forgotRes = await app.inject({
        method: 'POST',
        url: '/api/auth/forgot-password',
        payload: { username: 'thiago' },
      });
      expect(forgotRes.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('GET /.well-known/assetlinks.json returns configured JSON when env set and 404 when unset', async () => {
    const unsetSetup = await setupApp();
    try {
      const res = await unsetSetup.app.inject({
        method: 'GET',
        url: '/.well-known/assetlinks.json',
      });
      expect(res.statusCode).toBe(404);
    } finally {
      await unsetSetup.app.close();
    }

    const assetLinks = [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'br.com.tccodes.nos',
          sha256_cert_fingerprints: ['AA:BB:CC'],
        },
      },
    ];
    const setSetup = await setupApp({
      env: { ANDROID_ASSETLINKS_JSON: JSON.stringify(assetLinks) },
    });
    try {
      const res = await setSetup.app.inject({
        method: 'GET',
        url: '/.well-known/assetlinks.json',
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toMatch(/application\/json/i);
      expect(res.json()).toEqual(assetLinks);
    } finally {
      await setSetup.app.close();
    }
  });

  it('refreshes nos_session cookie automatically on sliding renewal', async () => {
    let nowMs = Date.parse('2026-01-01T00:00:00.000Z');
    const { app } = await setupApp({ now: () => new Date(nowMs) });
    try {
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username: 'thiago', password: 'thiago-strong-password' },
      });
      const cookie = cookiePair(extractSessionCookie(loginRes.headers['set-cookie']));

      // Advance 16 days (< 15 days left)
      nowMs += 16 * 24 * 60 * 60 * 1000;
      const meRes = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { cookie },
      });
      expect(meRes.statusCode).toBe(200);
      const refreshed = extractSessionCookie(meRes.headers['set-cookie']);
      expect(refreshed).toMatch(/Max-Age=2592000/i);
      expect(refreshed).toMatch(/HttpOnly/i);
    } finally {
      await app.close();
    }
  });

  it('serves SPA index.html with OpenGraph meta tags and keeps /api/* misses as 404 JSON', async () => {
    const distDir = mkdtempSync(path.join(tmpdir(), 'nos-web-dist-'));
    tempDirs.push(distDir);
    writeFileSync(
      path.join(distDir, 'index.html'),
      '<!doctype html><html><head><title>Nós</title></head><body><div id="root"></div></body></html>',
      'utf8',
    );
    writeFileSync(
      path.join(distDir, 'app.js'),
      'console.log("ok");',
      'utf8',
    );

    const { app } = await setupApp({ webDistDir: distDir });
    try {
      const rootRes = await app.inject({ method: 'GET', url: '/' });
      expect(rootRes.statusCode).toBe(200);
      expect(rootRes.headers['content-type']).toMatch(/text\/html/i);
      expect(rootRes.body).toContain('property="og:title" content="Nós — Thiago &amp; Nathaly"');
      expect(rootRes.body).toContain('property="og:url" content="https://nos.tccodes.com.br"');
      expect(rootRes.body).toContain('property="og:type" content="website"');

      const clientRouteRes = await app.inject({ method: 'GET', url: '/entrar' });
      expect(clientRouteRes.statusCode).toBe(200);
      expect(clientRouteRes.headers['content-type']).toMatch(/text\/html/i);
      expect(clientRouteRes.body).toContain('property="og:title"');

      const assetRes = await app.inject({ method: 'GET', url: '/app.js' });
      expect(assetRes.statusCode).toBe(200);
      expect(assetRes.body).toContain('console.log("ok");');

      const apiMissRes = await app.inject({ method: 'GET', url: '/api/nonexistent' });
      expect(apiMissRes.statusCode).toBe(404);
      expect(apiMissRes.headers['content-type']).toMatch(/application\/json/i);
      expect(apiMissRes.json()).toEqual({ error: 'Not Found' });
    } finally {
      await app.close();
    }
  });

  it('refuses to mount webDistDir when it overlaps UPLOAD_DIR', async () => {
    const uploadDir = mkdtempSync(path.join(tmpdir(), 'nos-uploads-'));
    tempDirs.push(uploadDir);
    const { app } = await setupApp({
      env: { UPLOAD_DIR: uploadDir },
      webDistDir: path.join(uploadDir, 'nested'),
    });
    await expect(app.ready()).rejects.toThrow(/UPLOAD_DIR/i);
    await app.close();
  });
});
