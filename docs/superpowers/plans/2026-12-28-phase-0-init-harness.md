# Nós (`nos.tccodes.com.br`) — Phase 0: Init Harness & Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the deployable, tested TypeScript monorepo init harness for **Nós** (`nos.tccodes.com.br`), delivering the Neon Suave OLED design system and geometric `nós+` brand mark, PWA shell with 5-tab iPhone navigation, PostgreSQL + Drizzle foundation, 2-user authentication with server-only CLI password reset, Docker + Traefik packaging, and an agent-executable `DEPLOY.md`.

**Architecture:** npm workspaces monorepo (`packages/shared`, `apps/api`, `apps/web`) in strict TypeScript. Fastify serves the REST API, future WebSocket layer, `/.well-known/assetlinks.json`, dynamic OpenGraph `/` injection, and the compiled React + Vite PWA (`vite-plugin-pwa` `injectManifest`) from a single `app` container paired with `postgres:16-alpine` behind Traefik.

**Tech Stack:** Node.js 22 (Docker) / 24 (local), npm workspaces, TypeScript 5.8, Zod 3, Fastify 5, `@fastify/cookie`, `@fastify/rate-limit`, `@fastify/static`, Drizzle ORM + `pg`, `sharp`, `web-push`, React 19, Vite 6, `vite-plugin-pwa`, Tailwind CSS v4, React Router 7, `lucide-react`, Vitest 3, Testing Library, Docker + Traefik.

**Spec:** [docs/superpowers/specs/2026-12-28-nos-couple-app-design.md](../specs/2026-12-28-nos-couple-app-design.md)

**Scope Note:** Per `writing-plans` scope rules, the full multi-module spec is broken into sequential phase plans, each producing working, testable software on its own. This plan covers **Phase 0 (Init Harness & Foundation)**. Subsequent plans will cover Phase 1 (Public Showcase, Feed, Timeline, Counters, Avatars & Frame Studio), Phase 2 (Realtime Chat, Web Push, OwnTracks Live Map & Geofencing), Phase 3 (Ideas + Gemini + Randomizer, SAC Triage Bot, Google Calendar, Goals), and Phase 4 (Visual Audit & Hardening).

---

## Global Constraints

- **Domain:** `nos.tccodes.com.br` (strictly no `+` in hostname).
- **Accounts:** Exactly 2 fixed usernames (`thiago`, `nathaly`); zero public registration routes; zero email/UI password-reset routes; password reset strictly via server CLI (`docker compose exec app npm run reset-password -- --user <thiago|nathaly> --password "<new>"`).
- **Session Cookies:** PostgreSQL-backed sessions with `HttpOnly`, `Secure` (when `NODE_ENV === 'production'`), `SameSite=Lax`, 30-day sliding expiration.
- **Passwords & Secrets:** Passwords hashed via Node `crypto.scrypt` with per-user random salt (no native C++ addons like `argon2`/`bcrypt`); OAuth/future secrets encrypted at rest with AES-256-GCM (`ENCRYPTION_KEY`).
- **Visual Direction (`Neon Suave` OLED iOS-Native):** Canvas `#050507`, surface `#101015`, elevated `#181822`, primary pink `#FF4D94` (accessible text `#FF85B8`), sky blue `#38BDF8` (`#7DD3FC`), emerald `#34D399` (`#6EE7B7`), primary text `#FAFAFC`, secondary text `#C4C6D0`; fonts `Space Grotesk` + `Inter` (`tabular-nums`); WCAG AA >= 4.5:1 contrast; minimum 44×44px touch targets; iPhone 17 Pro `viewport-fit=cover` and `env(safe-area-inset-*)`.
- **Media & Privacy:** Never expose `/app/uploads` as an unauthenticated static folder; private avatars/frames never appear on public `/`.
- **Deployment Footprint:** Exactly 2 containers (`app` + `postgres:16-alpine`) in `docker-compose.yml` with Traefik labels and configurable `TRAEFIK_NETWORK` / `TRAEFIK_CERTRESOLVER`.
- **Windows & Linux Compatibility:** All npm scripts and tests must run cleanly on both Windows PowerShell (local dev) and Linux containers (Docker/VPS).

## Review Focus

1. **Unauthenticated access to private APIs & routes:** Requests to `GET /api/auth/me` with missing, tampered, or expired session cookies must return `401` (never `500` or leaked user data), and unauthenticated navigation to `/app/*` in the SPA must redirect to `/login`. *(Pinned in Task 4 & Task 6)*
2. **Session isolation on server-side password reset:** Resetting `thiago`'s password via CLI must immediately invalidate every active session for `thiago` while keeping `nathaly`'s active sessions intact. *(Pinned in Task 5)*
3. **Login brute-force & username enumeration protection:** Repeated failed `POST /api/auth/login` calls from the same IP must return `429`, and wrong-username vs. wrong-password must return the exact same `401` message (`"Usuário ou senha inválidos"`) after constant-time work. *(Pinned in Task 4)*
4. **Probing forbidden endpoints & invalid CLI inputs:** Requests to `/api/auth/register` or `/api/auth/forgot-password` must return `404`, and `reset-password` must reject unknown usernames (anything other than `thiago`/`nathaly`) and passwords shorter than 8 characters with non-zero exit code. *(Pinned in Task 4 & Task 5)*
5. **Production misconfiguration & DB-down health:** Booting with `NODE_ENV=production` and missing or `< 32`-char `SESSION_SECRET`/`ENCRYPTION_KEY` must throw immediately during env validation; `GET /api/health` must return HTTP `503` with `{ status: "error", db: "down" }` when the DB query fails. *(Pinned in Task 3 & Task 4)*

---

## File Structure Map

```text
.
├── .env.example                          # Complete documented env template for dev & VPS
├── .gitignore                            # Ignores node_modules, dist, .env, uploads, .superpowers
├── PRODUCT.md                            # Product brief for impeccable / design workflow
├── DESIGN.md                             # Neon Suave OLED tokens, typography, brand rules
├── DEPLOY.md                             # Deterministic VPS deployment runbook for AI agents
├── Dockerfile                            # Multi-stage Node 22 build (shared + web + api)
├── docker-compose.yml                    # 2 containers (app + postgres:16-alpine) + Traefik labels
├── package.json                          # Root npm workspaces & unified scripts
├── tsconfig.base.json                    # Shared strict TypeScript compiler options
├── packages/
│   └── shared/
│       ├── package.json
│       ├── tsconfig.json
│       ├── vitest.config.ts
│       └── src/
│           ├── index.ts                  # Barrel exports
│           ├── constants.ts              # Couple usernames, Neon Suave tokens, limits
│           ├── auth.ts                   # Zod schemas for login, auth user, reset input
│           ├── health.ts                 # Zod schema for /api/health
│           └── auth.test.ts              # Unit tests for shared schemas & constants
├── apps/
│   ├── api/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── vitest.config.ts
│   │   ├── drizzle.config.ts
│   │   └── src/
│   │       ├── config/
│   │       │   ├── env.ts                # Zod env parser with fail-fast production checks
│   │       │   └── env.test.ts
│   │       ├── db/
│   │       │   ├── schema.ts             # Drizzle tables: users, sessions, couple_settings, media_files
│   │       │   ├── client.ts             # pg Pool + Drizzle db factory
│   │       │   ├── migrate.ts            # Programmatic Drizzle SQL migration runner
│   │       │   └── migrations/
│   │       │       └── 0000_init.sql     # Initial Phase 0 DDL migration
│   │       ├── lib/
│   │       │   ├── crypto.ts             # scrypt password hashing, token hashing, AES-256-GCM
│   │       │   └── crypto.test.ts
│   │       ├── services/
│   │       │   ├── auth.service.ts       # Seed, authenticate, sliding session, revoke, resetPassword
│   │       │   └── auth.service.test.ts
│   │       ├── plugins/
│   │       │   └── auth.plugin.ts        # Cookie session extraction, req.user, requireAuth
│   │       ├── routes/
│   │       │   ├── health.routes.ts      # GET /api/health (200 ok / 503 db down)
│   │       │   ├── health.routes.test.ts
│   │       │   ├── auth.routes.ts        # POST /login (rate-limited), POST /logout, GET /me
│   │       │   ├── auth.routes.test.ts
│   │       │   ├── well-known.routes.ts  # GET /.well-known/assetlinks.json (Android PWAPK)
│   │       │   └── spa.routes.ts         # Production static serving + OpenGraph meta injection
│   │       ├── cli/
│   │       │   ├── seed.ts               # Idempotent seed for thiago, nathaly & couple_settings
│   │       │   ├── reset-password.ts     # Server-only CLI password reset + session revocation
│   │       │   ├── reset-password.test.ts
│   │       │   └── generate-vapid.ts     # Generates VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY
│   │       ├── app.ts                    # buildApp(deps) Fastify factory
│   │       └── server.ts                 # Production/dev HTTP server entrypoint
│   └── web/
│       ├── package.json
│       ├── tsconfig.json
│       ├── vite.config.ts                # Vite + Tailwind v4 + vite-plugin-pwa (injectManifest)
│       ├── vitest.config.ts              # jsdom + Testing Library setup
│       ├── index.html                    # iOS PWA meta tags, viewport-fit=cover, Google Fonts
│       ├── scripts/
│       │   └── generate-icons.mjs        # Renders public/logo.svg into 180/192/512/maskable PNGs
│       ├── public/
│       │   ├── logo.svg                  # Geometric nós+ vector brand mark
│       │   └── icons/                    # Generated PNG icons for iPhone & Galaxy S PWAPK
│       └── src/
│           ├── main.tsx                  # App mount + Service Worker registration
│           ├── sw.ts                     # Workbox precache + Web Push + notificationclick
│           ├── App.tsx                   # Routes (/, /login, protected /app/*)
│           ├── App.test.tsx
│           ├── styles/
│           │   ├── tokens.css            # Neon Suave OLED tokens & safe-area utilities
│           │   └── global.css            # Tailwind v4 import & accessible base styles
│           ├── lib/
│           │   └── api.ts                # Typed fetch client + ApiError
│           ├── context/
│           │   └── AuthContext.tsx       # Auth state hydration, login, logout
│           ├── components/
│           │   ├── BrandMark.tsx         # Inline SVG nós+ logo component
│           │   ├── AppShell.tsx          # 5-tab iPhone bottom bar + desktop rail
│           │   └── AppShell.test.tsx
│           └── pages/
│               ├── PublicHomePage.tsx    # Public / showcase shell + Entrar CTA
│               ├── LoginPage.tsx         # Minimalist 2-user login (no signup/forgot-password)
│               ├── LoginPage.test.tsx
│               └── PrivateShellPages.tsx # Typed Phase 0 views for Início, Nós, Chat, Mapa, Hub
```

---

### Task 1: Git Init, Monorepo Workspace & `packages/shared` Contracts

**Files:**
- Create: `.gitignore`
- Create: `.env.example`
- Create: `package.json`
- Create: `tsconfig.base.json`
- Create: `packages/shared/package.json`
- Create: `packages/shared/tsconfig.json`
- Create: `packages/shared/vitest.config.ts`
- Create: `packages/shared/src/constants.ts`
- Create: `packages/shared/src/auth.ts`
- Create: `packages/shared/src/health.ts`
- Create: `packages/shared/src/index.ts`
- Test: `packages/shared/src/auth.test.ts`

**Interfaces:**
- Consumes: none (root workspace foundation).
- Produces (exported from `@nos/shared`):
  - `COUPLE_USERNAMES = ['thiago', 'nathaly'] as const`
  - `CoupleUsername` (`'thiago' | 'nathaly'`)
  - `MAX_SAVED_PLACES = 20`
  - `APP_DOMAIN = 'nos.tccodes.com.br'`
  - `NEON_SUAVE_TOKENS` (palette hex map matching Spec Section 5)
  - `usernameSchema`, `loginRequestSchema`, `resetPasswordInputSchema`, `authUserSchema`, `healthResponseSchema`
  - `LoginRequest`, `ResetPasswordInput`, `AuthUser`, `HealthResponse`

- [ ] **Step 1: Initialize git repository and root workspace files**

Run `git init` (if `.git` does not yet exist). Create:
- `.gitignore` ignoring `node_modules/`, `dist/`, `.env`, `.env.local`, `uploads/`, `.superpowers/`, `coverage/`, `*.tsbuildinfo`.
- `.env.example` documenting every variable from Spec Sections 3 & 8 (`NODE_ENV`, `PORT`, `APP_URL=https://nos.tccodes.com.br`, `DATABASE_URL`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `SESSION_SECRET`, `ENCRYPTION_KEY`, `SEED_THIAGO_PASSWORD`, `SEED_NATHALY_PASSWORD`, `UPLOAD_DIR=/app/uploads`, `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-2.5-flash`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `OWNTRACKS_TOKEN_THIAGO`, `OWNTRACKS_TOKEN_NATHALY`, `ANDROID_ASSETLINKS_JSON`, `TRAEFIK_NETWORK=traefik`, `TRAEFIK_CERTRESOLVER=letsencrypt`).
- `tsconfig.base.json` with `"target": "ES2022"`, `"module": "NodeNext"`, `"moduleResolution": "NodeNext"`, `"strict": true`, `"noUncheckedIndexedAccess": true`, `"skipLibCheck": true`.
- Root `package.json` with `"private": true`, `"workspaces": ["packages/*", "apps/*"]`, and root scripts: `build`, `test`, `typecheck`, `dev:api`, `dev:web`, `db:migrate`, `db:seed`, `reset-password`, `generate-vapid`.
- `packages/shared/package.json` (`"name": "@nos/shared"`, `"type": "module"`, exports `./dist/index.js`), `tsconfig.json`, `vitest.config.ts`.

Run: `npm install`
Expected: Installs workspace dependencies cleanly with zero errors.

- [ ] **Step 2: Write failing tests for `@nos/shared` contracts**

Create `packages/shared/src/auth.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  APP_DOMAIN,
  COUPLE_USERNAMES,
  MAX_SAVED_PLACES,
  NEON_SUAVE_TOKENS,
  authUserSchema,
  healthResponseSchema,
  loginRequestSchema,
  resetPasswordInputSchema,
} from './index.js';

describe('@nos/shared contracts', () => {
  it('exposes spec constants', () => {
    expect(APP_DOMAIN).toBe('nos.tccodes.com.br');
    expect(COUPLE_USERNAMES).toEqual(['thiago', 'nathaly']);
    expect(MAX_SAVED_PLACES).toBe(20);
    expect(NEON_SUAVE_TOKENS.canvas).toBe('#050507');
    expect(NEON_SUAVE_TOKENS.pink).toBe('#FF4D94');
    expect(NEON_SUAVE_TOKENS.blue).toBe('#38BDF8');
    expect(NEON_SUAVE_TOKENS.green).toBe('#34D399');
  });

  it('normalizes and validates loginRequestSchema', () => {
    const parsed = loginRequestSchema.parse({ username: ' Thiago ', password: 'secret123' });
    expect(parsed).toEqual({ username: 'thiago', password: 'secret123' });
    expect(() => loginRequestSchema.parse({ username: '', password: '' })).toThrow();
  });

  it('restricts resetPasswordInputSchema to couple usernames and >= 8 char password', () => {
    expect(resetPasswordInputSchema.parse({ user: 'nathaly', password: 'new-password-1' })).toEqual({
      user: 'nathaly',
      password: 'new-password-1',
    });
    expect(() => resetPasswordInputSchema.parse({ user: 'hacker', password: 'new-password-1' })).toThrow();
    expect(() => resetPasswordInputSchema.parse({ user: 'thiago', password: 'short' })).toThrow();
  });

  it('validates authUserSchema and healthResponseSchema', () => {
    expect(
      authUserSchema.parse({ id: 'u1', username: 'thiago', displayName: 'Thiago' }),
    ).toEqual({ id: 'u1', username: 'thiago', displayName: 'Thiago' });
    expect(
      healthResponseSchema.parse({ status: 'ok', db: 'up', timestamp: '2026-12-28T12:00:00.000Z' }).db,
    ).toBe('up');
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test --workspace=@nos/shared`
Expected: FAIL because `./index.js` and schema modules do not exist yet.

- [ ] **Step 4: Implement `@nos/shared` modules**

Implement:
- `packages/shared/src/constants.ts`: `COUPLE_USERNAMES`, `CoupleUsername`, `APP_DOMAIN`, `MAX_SAVED_PLACES`, `NEON_SUAVE_TOKENS` (exact hex values from Spec Section 5).
- `packages/shared/src/auth.ts`:
  - `usernameSchema`: `z.enum(COUPLE_USERNAMES)`
  - `loginRequestSchema`: `{ username: z.string().trim().toLowerCase().min(1), password: z.string().min(1) }` (accepts arbitrary non-empty strings so the login route does not short-circuit invalid usernames with a 400 that leaks valid accounts)
  - `resetPasswordInputSchema`: `{ user: usernameSchema, password: z.string().min(8).max(128) }`
  - `authUserSchema`: `{ id: z.string(), username: usernameSchema, displayName: z.string() }`
- `packages/shared/src/health.ts`: `healthResponseSchema` (`status: 'ok' | 'error'`, `db: 'up' | 'down'`, `timestamp: z.string().datetime()`).
- `packages/shared/src/index.ts`: barrel re-exports of all constants, schemas, and inferred TypeScript types.

- [ ] **Step 5: Run tests and build `@nos/shared`**

Run: `npm test --workspace=@nos/shared; npm run build --workspace=@nos/shared`
Expected: All 4 tests PASS and `packages/shared/dist/index.js` + `.d.ts` compile cleanly.

- [ ] **Step 6: Commit**

```bash
git add .gitignore .env.example package.json package-lock.json tsconfig.base.json packages/shared docs/superpowers
git commit -m "chore: initialize TypeScript monorepo and @nos/shared contracts"
```

---

### Task 2: Design System Foundation & Geometric `nós+` Brand Mark

**Files:**
- Create: `PRODUCT.md`
- Create: `DESIGN.md`
- Create: `apps/web/package.json` (minimal Phase 0 package with `vitest` and `sharp` as devDependencies for icon generation & tests; extended with React/Vite/Tailwind in Task 6)
- Create: `apps/web/public/logo.svg`
- Create: `apps/web/scripts/generate-icons.mjs`
- Create: `apps/web/public/icons/apple-touch-icon-180.png` (generated)
- Create: `apps/web/public/icons/icon-192.png` (generated)
- Create: `apps/web/public/icons/icon-512.png` (generated)
- Create: `apps/web/public/icons/icon-maskable-512.png` (generated)
- Test: `apps/web/scripts/generate-icons.test.mjs` (or Vitest test `apps/web/src/brand-assets.test.ts` validating SVG & PNG dimensions)

**Interfaces:**
- Consumes: `NEON_SUAVE_TOKENS` from `@nos/shared`.
- Produces:
  - `PRODUCT.md` and `DESIGN.md` (design source of truth consumed by `impeccable`, `ui-ux-pro-max`, and all Phase 1–4 UI tasks).
  - `apps/web/public/logo.svg` (geometric minimalist `nós+` monogram on OLED dark/transparent variants, optical clarity tested down to 16×16 favicon).
  - Real PNG icon set in `apps/web/public/icons/` (`180×180`, `192×192`, `512×512`, `512×512` maskable with safe zone) ready for iPhone 17 Pro Home Screen & Galaxy S PWAPK.

- [ ] **Step 1: Author `PRODUCT.md` and `DESIGN.md` incorporating the design references**

Create:
- `PRODUCT.md`: audience (Thiago & Nathaly + public visitors on `nos.tccodes.com.br`), surface modes (Public showcase = Experience, Private app = Operate), tone (minimalist romantic with playful formal meme tone exclusively inside SAC), platform targets (iPhone 17 Pro OLED PWA + Galaxy S PWAPK).
- `DESIGN.md`: exact **Neon Suave** token ramp (`#050507`, `#101015`, `#181822`, `#FF4D94`, `#FF85B8`, `#38BDF8`, `#7DD3FC`, `#34D399`, `#6EE7B7`, `#FAFAFC`, `#C4C6D0`), semantic color usage matrix (pink = brand/romance/likes/couple events; blue = calendar/map/filters; green = common free days/home status/resolved), typography scale (`Space Grotesk` display + `Inter` UI with `tabular-nums`, floor >= 11px / body 16px), 44×44px touch targets, safe-area inset rules, reduced-motion rules, and anti-AI-slop rules (no generic purple gradients, no glassmorphism overload, no emojis as UI icons — use geometric SVGs/`lucide-react`).

- [ ] **Step 2: Craft geometric `apps/web/public/logo.svg` and write failing asset verification test**

Design `apps/web/public/logo.svg` on a clean `512×512` geometric grid: rounded dark OLED squircle backdrop (`#050507`) with a refined interlocking minimalist ribbon/monogram forming `n+` (or `T+N` heart-knot geometry) in `#FAFAFC` with a crisp `#FF4D94` sakura pink `+` spark — legible at both 512px splash and 16px favicon, zero raster dependencies.

Create `apps/web/src/brand-assets.test.ts`:

```ts
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

const publicDir = path.resolve(import.meta.dirname, '../public');

describe('brand mark & PWA icon assets', () => {
  it('has a valid geometric SVG logo', () => {
    const svg = fs.readFileSync(path.join(publicDir, 'logo.svg'), 'utf8');
    expect(svg).toContain('<svg');
    expect(svg).toContain('viewBox="0 0 512 512"');
    expect(svg).toContain('#FF4D94');
  });

  it('has all required iPhone and Android maskable PNG icons at exact dimensions', async () => {
    const expected: Array<[string, number]> = [
      ['icons/apple-touch-icon-180.png', 180],
      ['icons/icon-192.png', 192],
      ['icons/icon-512.png', 512],
      ['icons/icon-maskable-512.png', 512],
    ];
    for (const [rel, size] of expected) {
      const meta = await sharp(path.join(publicDir, rel)).metadata();
      expect(meta.format).toBe('png');
      expect(meta.width).toBe(size);
      expect(meta.height).toBe(size);
    }
  });
});
```

- [ ] **Step 3: Run test to verify PNG icon assertion fails**

Ensure minimal `apps/web/package.json` + `vitest` + `sharp` are installed, then run:
`npx vitest run apps/web/src/brand-assets.test.ts`
Expected: FAIL because `public/icons/*.png` have not been generated yet.

- [ ] **Step 4: Implement `apps/web/scripts/generate-icons.mjs` and generate the icon set**

Write `apps/web/scripts/generate-icons.mjs` using `sharp` to render `public/logo.svg` into:
- `public/icons/apple-touch-icon-180.png` (180×180, opaque `#050507` background for iOS)
- `public/icons/icon-192.png` (192×192)
- `public/icons/icon-512.png` (512×512)
- `public/icons/icon-maskable-512.png` (512×512 with artwork inset to 72% centered on `#050507` safe zone for Android adaptive maskable icons)

Run: `node apps/web/scripts/generate-icons.mjs`

- [ ] **Step 5: Run asset verification test**

Run: `npx vitest run apps/web/src/brand-assets.test.ts`
Expected: PASS (2 tests passing).

- [ ] **Step 6: Commit**

```bash
git add PRODUCT.md DESIGN.md apps/web/public apps/web/scripts/generate-icons.mjs apps/web/src/brand-assets.test.ts
git commit -m "design: add PRODUCT.md, DESIGN.md, geometric logo and PWA icon set"
```

---

### Task 3: Database Layer, Drizzle Schema, Migrations, Env Validation & Crypto Utilities (`apps/api`)

**Files:**
- Create: `apps/api/package.json`
- Create: `apps/api/tsconfig.json`
- Create: `apps/api/vitest.config.ts`
- Create: `apps/api/drizzle.config.ts`
- Create: `apps/api/src/config/env.ts`
- Create: `apps/api/src/lib/crypto.ts`
- Create: `apps/api/src/db/schema.ts`
- Create: `apps/api/src/db/client.ts`
- Create: `apps/api/src/db/migrate.ts`
- Create: `apps/api/src/db/migrations/0000_init.sql`
- Create: `apps/api/src/db/migrations/meta/_journal.json`
- Test: `apps/api/src/config/env.test.ts`
- Test: `apps/api/src/lib/crypto.test.ts`

**Interfaces:**
- Consumes: `@nos/shared`.
- Produces:
  - `loadEnv(source?: NodeJS.ProcessEnv): AppEnv`
  - `hashPassword(password: string): Promise<string>` and `verifyPassword(password: string, storedHash: string): Promise<boolean>`
  - `generateSessionToken(): string`, `hashToken(rawToken: string): string`
  - `encryptSecret(plaintext: string, keyHexOrUtf8: string): string` and `decryptSecret(ciphertext: string, keyHexOrUtf8: string): string`
  - Drizzle tables (`users`, `sessions`, `coupleSettings`, `mediaFiles`) and `createDb(databaseUrl: string)` / `runMigrations(databaseUrl: string): Promise<void>`.

- [ ] **Step 1: Scaffold `apps/api` package metadata and install dependencies**

Create `apps/api/package.json` (`"name": "@nos/api"`, `"type": "module"`, dependencies: `@nos/shared`, `fastify`, `@fastify/cookie`, `@fastify/rate-limit`, `@fastify/static`, `drizzle-orm`, `pg`, `web-push`, `zod`; devDependencies: `drizzle-kit`, `tsx`, `vitest`, `@types/node`, `@types/pg`, `@types/web-push`, `typescript`), `tsconfig.json`, `vitest.config.ts`, `drizzle.config.ts`. Run `npm install`.

- [ ] **Step 2: Write failing tests for env validation (Review Focus #5) and crypto utilities**

Create `apps/api/src/config/env.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

describe('loadEnv', () => {
  it('fails fast in production when SESSION_SECRET or ENCRYPTION_KEY is missing or < 32 chars', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://nos:pass@postgres:5432/nos',
        SESSION_SECRET: 'too-short',
        ENCRYPTION_KEY: 'a'.repeat(32),
      }),
    ).toThrow(/SESSION_SECRET/);

    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://nos:pass@postgres:5432/nos',
        SESSION_SECRET: 'a'.repeat(32),
        ENCRYPTION_KEY: 'short',
      }),
    ).toThrow(/ENCRYPTION_KEY/);
  });

  it('parses valid production config with defaults', () => {
    const env = loadEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://nos:pass@postgres:5432/nos',
      SESSION_SECRET: 's'.repeat(32),
      ENCRYPTION_KEY: 'e'.repeat(32),
    });
    expect(env.PORT).toBe(3000);
    expect(env.APP_URL).toBe('https://nos.tccodes.com.br');
    expect(env.UPLOAD_DIR).toBe('/app/uploads');
  });
});
```

Create `apps/api/src/lib/crypto.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  generateSessionToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from './crypto.js';

describe('crypto utilities', () => {
  it('hashes and verifies passwords with per-password random salts', async () => {
    const h1 = await hashPassword('super-secret-pass');
    const h2 = await hashPassword('super-secret-pass');
    expect(h1).not.toBe(h2);
    expect(await verifyPassword('super-secret-pass', h1)).toBe(true);
    expect(await verifyPassword('wrong-pass', h1)).toBe(false);
    expect(await verifyPassword('any', 'malformed-hash')).toBe(false);
  });

  it('generates high-entropy session tokens and deterministic SHA-256 hashes', () => {
    const t1 = generateSessionToken();
    const t2 = generateSessionToken();
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(43);
    expect(hashToken(t1)).toBe(hashToken(t1));
    expect(hashToken(t1)).not.toBe(t1);
  });

  it('encrypts and decrypts secrets with AES-256-GCM and rejects tampering', () => {
    const key = 'k'.repeat(32);
    const enc = encryptSecret('google-refresh-token-123', key);
    expect(enc).not.toContain('google-refresh-token-123');
    expect(decryptSecret(enc, key)).toBe('google-refresh-token-123');
    const tampered = enc.slice(0, -2) + (enc.endsWith('aa') ? 'bb' : 'aa');
    expect(() => decryptSecret(tampered, key)).toThrow();
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npm test --workspace=@nos/api`
Expected: FAIL because `env.ts` and `crypto.ts` do not exist.

- [ ] **Step 4: Implement `env.ts`, `crypto.ts`, Drizzle `schema.ts`, `client.ts`, and initial SQL migration**

Implement:
- `apps/api/src/config/env.ts`: `loadEnv(source = process.env)` using Zod; enforces `SESSION_SECRET.length >= 32` and `ENCRYPTION_KEY.length >= 32` when `NODE_ENV === 'production'` (provides safe dev-only defaults when `NODE_ENV !== 'production'`). Parses optional `ANDROID_ASSETLINKS_JSON`, `UPLOAD_DIR`, `APP_URL`, `PORT`, `SEED_THIAGO_PASSWORD`, `SEED_NATHALY_PASSWORD`.
- `apps/api/src/lib/crypto.ts`:
  - `hashPassword` / `verifyPassword`: `crypto.scrypt` (`N=16384, r=8, p=1`, 64-byte key, 16-byte random salt, encoded `scrypt$<saltHex>$<keyHex>`) with `crypto.timingSafeEqual`.
  - `generateSessionToken`: `crypto.randomBytes(32).toString('base64url')`; `hashToken`: SHA-256 hex digest.
  - `encryptSecret` / `decryptSecret`: derives 32-byte key via SHA-256 of `ENCRYPTION_KEY`, AES-256-GCM with random 12-byte IV, encoded `gcm$<ivHex>$<tagHex>$<cipherHex>`.
- `apps/api/src/db/schema.ts`: Drizzle `pgTable` definitions matching Spec Section 7 for Phase 0:
  - `users`: `id` (uuid pk), `username` (text unique not null), `displayName` (text not null), `passwordHash` (text not null), `avatarMediaId` (uuid nullable), `activeFrameId` (uuid nullable), `owntracksTokenHash` (text nullable), `pendingWaypointsSync` (boolean default false), `pendingLocationRequest` (boolean default false), `createdAt` (timestamp with tz default now).
  - `sessions`: `id` (uuid pk), `userId` (uuid fk -> `users.id` onDelete cascade), `tokenHash` (text unique not null), `expiresAt` (timestamp with tz not null), `createdAt` (timestamp with tz default now).
  - `mediaFiles`: `id` (uuid pk), `storagePath` (text not null), `mimeType` (text not null), `width` (integer nullable), `height` (integer nullable), `sizeBytes` (integer not null), `ownerUserId` (uuid fk -> `users.id` nullable), `visibilityScope` (text not null — `'public_cover' | 'post' | 'timeline' | 'private_avatar' | 'private_frame' | 'private_chat'`), `createdAt` (timestamp with tz default now).
  - `coupleSettings`: `id` (integer pk default 1), `publicCoverMediaId` (uuid fk -> `mediaFiles.id` nullable), `publicSubtitle` (text nullable), `regionCity` (text nullable), `weekdayFreeStart` (text default `'18:00'`), `weekdayFreeEnd` (text default `'23:00'`), `weekendFreeStart` (text default `'09:00'`), `weekendFreeEnd` (text default `'23:00'`), `updatedAt` (timestamp with tz default now).
- `apps/api/src/db/client.ts` & `apps/api/src/db/migrate.ts` + generated `apps/api/src/db/migrations/0000_init.sql` (via `npx drizzle-kit generate` or exact matching Drizzle journal).

- [ ] **Step 5: Run tests and TypeScript check**

Run: `npm test --workspace=@nos/api; npm run typecheck --workspace=@nos/api`
Expected: PASS (5 tests passing, 0 TS errors).

- [ ] **Step 6: Commit**

```bash
git add apps/api package-lock.json
git commit -m "feat(api): add env validation, scrypt/AES-GCM crypto, and Drizzle Phase 0 schema"
```

---

### Task 4: Authentication Service, Fastify App Factory, Auth Routes, Health & AssetLinks (`apps/api`)

**Files:**
- Create: `apps/api/src/services/auth.service.ts`
- Create: `apps/api/src/plugins/auth.plugin.ts`
- Create: `apps/api/src/routes/health.routes.ts`
- Create: `apps/api/src/routes/auth.routes.ts`
- Create: `apps/api/src/routes/well-known.routes.ts`
- Create: `apps/api/src/routes/spa.routes.ts`
- Create: `apps/api/src/app.ts`
- Create: `apps/api/src/server.ts`
- Test: `apps/api/src/services/auth.test-helpers.ts`
- Test: `apps/api/src/services/auth.service.test.ts`
- Test: `apps/api/src/routes/health.routes.test.ts`
- Test: `apps/api/src/routes/auth.routes.test.ts`

**Interfaces:**
- Consumes: `@nos/shared`, `loadEnv`, `crypto.ts`, `schema.ts`, `client.ts`.
- Produces:
  - `AuthRepository` interface (abstracts DB persistence cleanly so service/route tests run deterministically in-memory AND against real Postgres!) + `createPgAuthRepository(db)` + `createInMemoryAuthRepository()` (exported from `apps/api/src/services/auth.test-helpers.ts`)
  - `AuthService`:
    - `seedCoupleUsers(passwords: { thiago: string; nathaly: string }): Promise<{ created: CoupleUsername[] }>`
    - `authenticate(username: string, password: string): Promise<{ user: AuthUser; rawToken: string; expiresAt: Date } | null>`
    - `validateSession(rawToken: string): Promise<{ user: AuthUser; expiresAt: Date; renewed: boolean } | null>` (30-day sliding renewal when remaining TTL < 15 days)
    - `logout(rawToken: string): Promise<void>`
    - `resetPassword(username: CoupleUsername, newPassword: string): Promise<void>` (hashes new password & revokes ALL active sessions for `username` only)
  - `buildApp(opts: { env: AppEnv; authService: AuthService; checkDb: () => Promise<boolean>; webDistDir?: string }): FastifyInstance`
  - HTTP endpoints:
    - `GET /api/health` (`200` `{ status: 'ok', db: 'up', timestamp }` or `503` `{ status: 'error', db: 'down', timestamp }`)
    - `POST /api/auth/login` (rate-limited: 5 attempts / 15 min per IP, sets `nos_session` cookie `HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000` + `Secure` in prod)
    - `POST /api/auth/logout` (revokes session & clears `nos_session` cookie)
    - `GET /api/auth/me` (returns `{ user }` or `401`)
    - `GET /.well-known/assetlinks.json` (`200` JSON when `ANDROID_ASSETLINKS_JSON` is set, else `404`)
    - `GET /*` SPA fallback (serves `apps/web/dist/index.html` with OpenGraph meta tags for `nos.tccodes.com.br`; API `/api/*` misses always return `404` JSON, never `index.html`).

- [ ] **Step 1: Write failing tests for AuthService, Health, and Auth Routes (covering Review Focus #1, #2, #3, #4, #5)**

Create `apps/api/src/services/auth.service.test.ts`:
- `seeds thiago and nathaly idempotently without overwriting existing users`
- `authenticates valid credentials and rejects unknown user or wrong password using constant-time dummy verification`
- `validates session, rejects expired session, and slides 30-day expiration when < 15 days remain`
- `resetPassword updates hash and revokes ONLY target user sessions while preserving partner sessions`

Create `apps/api/src/routes/health.routes.test.ts`:
- `returns 200 with db: "up" when database responds`
- `returns 503 with status: "error", db: "down" when database check fails`

Create `apps/api/src/routes/auth.routes.test.ts`:
- `POST /api/auth/login sets HttpOnly SameSite=Lax cookie and GET /api/auth/me returns user`
- `GET /api/auth/me returns 401 for missing, tampered, or logged-out cookie`
- `POST /api/auth/login returns identical 401 "Usuário ou senha inválidos" for unknown user and wrong password`
- `POST /api/auth/login returns 429 Too Many Requests after 5 failed attempts from same IP`
- `POST /api/auth/register and POST /api/auth/forgot-password return 404`
- `GET /.well-known/assetlinks.json returns configured JSON when env set and 404 when unset`

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test --workspace=@nos/api`
Expected: FAIL because `auth.service.ts`, `app.ts`, and route files do not exist.

- [ ] **Step 3: Implement `AuthService`, `auth.plugin.ts`, routes, `buildApp`, and `server.ts`**

Implement:
- `apps/api/src/services/auth.service.ts`: define `AuthRepository`, `createPgAuthRepository(db)`, and `createAuthService(repo)` with precomputed dummy scrypt hash so nonexistent usernames still pay full scrypt verification cost (mitigating timing enumeration).
- `apps/api/src/plugins/auth.plugin.ts`: registers `@fastify/cookie`, attaches `request.authUser`, sets/clears `nos_session` cookie (with `secure: env.NODE_ENV === 'production'`, `httpOnly: true`, `sameSite: 'lax'`, `path: '/'`, `maxAge: 30 * 24 * 60 * 60`), refreshes cookie automatically when `validateSession` returns `renewed: true`, exports `requireAuth`.
- `apps/api/src/routes/health.routes.ts`: calls `checkDb()`; returns `200` on `true`, `503` on `false`/thrown error.
- `apps/api/src/routes/auth.routes.ts`: registers `@fastify/rate-limit` scoped to `POST /api/auth/login` (max `5` per `15 minutes` on failure/attempts, configurable via `buildApp` options for tests). Generic error message `"Usuário ou senha inválidos"`.
- `apps/api/src/routes/well-known.routes.ts`: serves parsed `env.ANDROID_ASSETLINKS_JSON` with `Content-Type: application/json`, or `404`.
- `apps/api/src/routes/spa.routes.ts`: when `webDistDir` exists, serves static assets via `@fastify/static` (strictly ONLY `webDistDir`, never `UPLOAD_DIR`), injects OpenGraph tags (`og:title="Nós — Thiago & Nathaly"`, `og:url="https://nos.tccodes.com.br"`, `og:type="website"`) on HTML fallback for non-`/api` routes.
- `apps/api/src/app.ts` & `apps/api/src/server.ts`.

- [ ] **Step 4: Run all API tests and typecheck**

Run: `npm test --workspace=@nos/api; npm run typecheck --workspace=@nos/api`
Expected: All unit & integration tests PASS with 0 TS errors.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src
git commit -m "feat(api): add Fastify app, 2-user auth with rate limiting, health and assetlinks"
```

---

### Task 5: Server-Side CLIs — Seed, Password Reset & VAPID Key Generator (`apps/api`)

**Files:**
- Create: `apps/api/src/cli/seed.ts`
- Create: `apps/api/src/cli/reset-password.ts`
- Create: `apps/api/src/cli/generate-vapid.ts`
- Test: `apps/api/src/cli/reset-password.test.ts`

**Interfaces:**
- Consumes: `resetPasswordInputSchema` from `@nos/shared`, `AuthService`, `createDb`, `runMigrations`, `createInMemoryAuthRepository` from `apps/api/src/services/auth.test-helpers.ts`.
- Produces:
  - `parseResetPasswordArgs(argv: string[]): ResetPasswordInput`
  - `runResetPasswordCli(argv: string[], authService: Pick<AuthService, 'resetPassword'>): Promise<{ user: CoupleUsername }>`
  - Production-safe compiled CLI entrypoints (`apps/api/dist/cli/seed.js`, `reset-password.js`, `generate-vapid.js`, `apps/api/dist/db/migrate.js`) wired to root & `apps/api` npm scripts using plain `node` (so they run inside the `--omit=dev` Docker runner without `tsx`):
    - `npm run db:migrate`
    - `npm run db:seed`
    - `npm run reset-password -- --user <thiago|nathaly> --password "<new>"`
    - `npm run generate-vapid`

- [ ] **Step 1: Write failing tests for server-side password reset CLI (Review Focus #2 & #4)**

Create `apps/api/src/cli/reset-password.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { parseResetPasswordArgs, runResetPasswordCli } from './reset-password.js';
import { createAuthService } from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';

describe('reset-password CLI', () => {
  it('parses --user and --password flags cleanly', () => {
    expect(parseResetPasswordArgs(['--user', 'nathaly', '--password', 'new-secret-99'])).toEqual({
      user: 'nathaly',
      password: 'new-secret-99',
    });
  });

  it('rejects unknown usernames and passwords shorter than 8 characters', () => {
    expect(() => parseResetPasswordArgs(['--user', 'stranger', '--password', 'validpass1'])).toThrow();
    expect(() => parseResetPasswordArgs(['--user', 'thiago', '--password', '1234567'])).toThrow();
  });

  it('updates target password and revokes only target user sessions', async () => {
    const repo = createInMemoryAuthRepository();
    const auth = createAuthService(repo);
    await auth.seedCoupleUsers({ thiago: 'old-thiago-1', nathaly: 'old-nathaly-1' });

    const thiagoSess = await auth.authenticate('thiago', 'old-thiago-1');
    const nathalySess = await auth.authenticate('nathaly', 'old-nathaly-1');
    expect(thiagoSess && nathalySess).toBeTruthy();

    await runResetPasswordCli(['--user', 'thiago', '--password', 'brand-new-pass'], auth);

    expect(await auth.validateSession(thiagoSess!.rawToken)).toBeNull();
    expect(await auth.validateSession(nathalySess!.rawToken)).not.toBeNull();
    expect(await auth.authenticate('thiago', 'old-thiago-1')).toBeNull();
    expect(await auth.authenticate('thiago', 'brand-new-pass')).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=@nos/api`
Expected: FAIL because `reset-password.ts` does not exist yet.

- [ ] **Step 3: Implement `seed.ts`, `reset-password.ts`, and `generate-vapid.ts`**

Implement:
- `apps/api/src/cli/reset-password.ts`: exports `parseResetPasswordArgs` and `runResetPasswordCli`; when run directly as CLI entrypoint, connects via `createDb`, calls `runResetPasswordCli(process.argv.slice(2), authService)`, prints confirmation without logging the plaintext password, exits `0` on success or `1` with clear usage message on error.
- `apps/api/src/cli/seed.ts`: runs idempotent `seedCoupleUsers` using `SEED_THIAGO_PASSWORD` & `SEED_NATHALY_PASSWORD` (failing clearly if missing when users do not exist yet) and inserts singleton row `couple_settings (id = 1)`.
- `apps/api/src/cli/generate-vapid.ts`: calls `webpush.generateVAPIDKeys()` and prints `VAPID_PUBLIC_KEY=...` and `VAPID_PRIVATE_KEY=...`.
- Wire root and `apps/api` npm scripts (`db:migrate`, `db:seed`, `reset-password`, `generate-vapid`) to execute compiled `node dist/cli/*.js` (and `node dist/db/migrate.js`) so they work identically in the `--omit=dev` Docker container without requiring `tsx`.

- [ ] **Step 4: Build API, run tests, and verify compiled `generate-vapid` CLI**

Run: `npm run build --workspace=@nos/api; npm test --workspace=@nos/api; npm run generate-vapid`
Expected: API builds cleanly, all API tests PASS, and `generate-vapid` runs via plain `node` and prints valid `VAPID_PUBLIC_KEY=` and `VAPID_PRIVATE_KEY=` lines.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/cli apps/api/src/services package.json apps/api/package.json
git commit -m "feat(api): add server-only reset-password, seed, and generate-vapid CLIs"
```

---

### Task 6: React + Vite PWA Shell, Neon Suave Tokens, Auth Flow & 5-Tab iPhone Navigation (`apps/web`)

**Files:**
- Modify: `apps/web/package.json`
- Create: `apps/web/tsconfig.json`
- Create: `apps/web/vite.config.ts`
- Create: `apps/web/vitest.config.ts`
- Create: `apps/web/index.html`
- Create: `apps/web/src/styles/tokens.css`
- Create: `apps/web/src/styles/global.css`
- Create: `apps/web/src/sw.ts`
- Create: `apps/web/src/lib/api.ts`
- Create: `apps/web/src/context/AuthContext.tsx`
- Create: `apps/web/src/components/BrandMark.tsx`
- Create: `apps/web/src/components/AppShell.tsx`
- Create: `apps/web/src/pages/PublicHomePage.tsx`
- Create: `apps/web/src/pages/LoginPage.tsx`
- Create: `apps/web/src/pages/PrivateShellPages.tsx`
- Create: `apps/web/src/App.tsx`
- Create: `apps/web/src/main.tsx`
- Test: `apps/web/src/components/AppShell.test.tsx`
- Test: `apps/web/src/pages/LoginPage.test.tsx`
- Test: `apps/web/src/App.test.tsx`

**Interfaces:**
- Consumes: `@nos/shared` (`AuthUser`, `LoginRequest`), API routes `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`.
- Produces:
  - PWA bundle in `apps/web/dist` with Web Manifest (`name: "Nós — Thiago & Nathaly"`, `short_name: "Nós"`, `display: "standalone"`, `theme_color: "#050507"`, `background_color: "#050507"`, `icons` including `maskable`) and `injectManifest` Service Worker handling `push` + `notificationclick`.
  - `<AuthProvider>` + `useAuth()` hook (`{ user, loading, login, logout }`).
  - `<AppShell>` providing the 5-tab mobile bottom bar (`Início` `/app`, `Nós` `/app/nos`, `Chat` `/app/chat`, `Mapa` `/app/mapa`, `Hub` `/app/hub`) with >= 44×44px tap targets and `safe-area-inset-bottom`, plus responsive desktop left rail.
  - Routes: `/` (`PublicHomePage`), `/login` (`LoginPage`), `/app/*` (protected by auth guard).

- [ ] **Step 1: Configure `apps/web` Vite, Tailwind v4, `vite-plugin-pwa`, and `index.html`**

Update `apps/web/package.json` with dependencies (`@nos/shared`, `react`, `react-dom`, `react-router-dom`, `lucide-react`) and devDependencies (`vite`, `@vitejs/plugin-react`, `vite-plugin-pwa`, `workbox-precaching`, `tailwindcss`, `@tailwindcss/vite`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `@types/react`, `@types/react-dom`, `typescript`). Run `npm install`.

Configure:
- `apps/web/index.html`: `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />`, `<meta name="theme-color" content="#050507" />`, `<meta name="apple-mobile-web-app-capable" content="yes" />`, `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />`, `<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png" />`, Google Fonts `Space Grotesk` + `Inter`.
- `apps/web/vite.config.ts`: React plugin, Tailwind v4 plugin, `VitePWA({ strategies: 'injectManifest', srcDir: 'src', filename: 'sw.ts', registerType: 'autoUpdate', manifest: { ... } })`, and dev proxy `/api` -> `http://localhost:3000`.
- `apps/web/src/styles/tokens.css` & `global.css`: exact Neon Suave OLED tokens from `DESIGN.md`, `tabular-nums` helper, safe-area padding classes, accessible focus rings (`#FF85B8`).
- `apps/web/src/sw.ts`: Workbox `precacheAndRoute(self.__WB_MANIFEST)`, `push` listener rendering notification (`title`, `body`, `icon: '/icons/icon-192.png'`, `data.deepLink`), and `notificationclick` focusing or opening the deep-linked URL.

- [ ] **Step 2: Write failing frontend tests for AppShell, LoginPage, and Protected Routing (Review Focus #1)**

Create `apps/web/src/components/AppShell.test.tsx`:
- Verifies all 5 tabs (`Início`, `Nós`, `Chat`, `Mapa`, `Hub`) render with accessible `nav` landmark, proper links, and `aria-current="page"` on the active tab.

Create `apps/web/src/pages/LoginPage.test.tsx`:
- Submits valid credentials through `onLogin` / `AuthContext` and navigates to `/app`.
- Displays error message on `401` (`"Usuário ou senha inválidos"`).
- Asserts there is **no** signup button/link and **no** "esqueci minha senha" link, while displaying the subtle note that password reset is handled on the server.

Create `apps/web/src/App.test.tsx`:
- Renders public showcase on `/` with `"Entrar"` link and no private avatars when unauthenticated (`GET /api/auth/me` returns `401`).
- Redirects unauthenticated visits to `/app/chat` straight to `/login`.
- Renders private 5-tab `AppShell` on `/app` when authenticated (`GET /api/auth/me` returns Thiago).

- [ ] **Step 3: Run frontend tests to verify they fail**

Run: `npm test --workspace=@nos/web`
Expected: FAIL because components and pages do not exist yet.

- [ ] **Step 4: Implement `api.ts`, `AuthContext.tsx`, `BrandMark.tsx`, `AppShell.tsx`, pages, `App.tsx`, and `main.tsx`**

Implement cleanly following `DESIGN.md` (strict contrast WCAG AA >= 4.5:1, min 44×44px tap targets, no emojis as UI icons — use `lucide-react`, no generic purple gradients):
- `apps/web/src/lib/api.ts`: `apiFetch<T>(path, init)` with `credentials: 'include'`, `ApiError(status, message)`.
- `apps/web/src/context/AuthContext.tsx`: calls `GET /api/auth/me` on mount, exposes `login(creds)` and `logout()`.
- `apps/web/src/components/BrandMark.tsx`: crisp inline geometric `nós+` SVG mark.
- `apps/web/src/components/AppShell.tsx`: 5-tab fixed bottom navigation on `< md` (`pb-[env(safe-area-inset-bottom)]`) and slim left rail on `>= md`, using `lucide-react` icons (`Home`, `Heart`, `MessageCircle`, `MapPin`, `LayoutGrid`).
- `apps/web/src/pages/PublicHomePage.tsx`: romantic minimalist OLED public showcase shell with `BrandMark`, public cover card (ready for Phase 1 upload), clean preview slots for public counters/posts/timeline, and `"Entrar"` button.
- `apps/web/src/pages/LoginPage.tsx`: minimalist OLED login form with explicit visible `<label>` elements, accessible error alert near submit, and subtle server-reset note.
- `apps/web/src/pages/PrivateShellPages.tsx`: clean Phase 0 workspace views for `Início`, `Nós`, `Chat`, `Mapa`, and `Hub` (with working `"Sair"` button and session info in `Hub`).
- `apps/web/src/App.tsx` & `apps/web/src/main.tsx`.

- [ ] **Step 5: Run frontend tests, TypeScript check, and full PWA production build**

Run: `npm test --workspace=@nos/web; npm run typecheck --workspace=@nos/web; npm run build --workspace=@nos/web`
Expected: All web tests PASS (including brand-assets), 0 TS errors, `apps/web/dist/manifest.webmanifest` and `apps/web/dist/sw.js` generated cleanly.

- [ ] **Step 6: Commit**

```bash
git add apps/web package-lock.json
git commit -m "feat(web): build Neon Suave OLED PWA shell, auth flow, and 5-tab iPhone nav"
```

---

### Task 7: Docker Multi-Stage Build, Traefik Compose & Agent VPS Deployment Runbook (`DEPLOY.md`)

**Files:**
- Create: `Dockerfile`
- Create: `.dockerignore`
- Create: `docker-compose.yml`
- Create: `DEPLOY.md`

**Interfaces:**
- Consumes: workspace build scripts (`npm run build`), `apps/api/dist/server.js`, `apps/web/dist`, `GET /api/health`, `npm run db:seed`, `npm run reset-password`, `npm run generate-vapid`.
- Produces:
  - Reproducible multi-stage `Dockerfile` (Node 22 slim, non-root user, built-in `HEALTHCHECK` against `http://127.0.0.1:3000/api/health`).
  - Production `docker-compose.yml` (2 services: `app` + `postgres:16-alpine`, named volumes `pgdata` & `uploads`, external Traefik network `${TRAEFIK_NETWORK:-traefik}`, HTTPS router for `Host(\`nos.tccodes.com.br\`)`, TLS certresolver `${TRAEFIK_CERTRESOLVER:-letsencrypt}`).
  - Agent-executable `DEPLOY.md` covering every VPS step deterministically.

- [ ] **Step 1: Author `.dockerignore`, `Dockerfile`, and `docker-compose.yml`**

Create:
- `.dockerignore`: excludes `node_modules`, `dist`, `.git`, `.env`, `.superpowers`, `uploads`, `docs`, `*.log`.
- `Dockerfile`:
  - Stage `builder` (`node:22-slim`): copies root + workspace `package.json` & `package-lock.json`, runs `npm ci`, copies source, builds `@nos/shared`, `@nos/web`, and `@nos/api`.
  - Stage `runner` (`node:22-slim`): installs production deps only (`npm ci --omit=dev`), copies built `dist` folders + SQL migrations (`apps/api/src/db/migrations`), creates `/app/uploads` owned by `node`, switches to `USER node`, exposes `3000`, sets `HEALTHCHECK` hitting `http://127.0.0.1:3000/api/health`, starts `node apps/api/dist/server.js`.
- `docker-compose.yml`:
  - `postgres`: `postgres:16-alpine`, `pgdata:/var/lib/postgresql/data`, `pg_isready` healthcheck, internal network `nos_internal`.
  - `app`: builds `.`, `depends_on: postgres (condition: service_healthy)`, mounts `uploads:/app/uploads`, `env_file: .env`, attached to `nos_internal` and external `${TRAEFIK_NETWORK:-traefik}`, Traefik labels routing `Host(\`nos.tccodes.com.br\`)` on `websecure` with TLS certresolver `${TRAEFIK_CERTRESOLVER:-letsencrypt}` and port `3000`.

- [ ] **Step 2: Author agent-executable `DEPLOY.md`**

Include deterministic, copy-pasteable sections for an AI agent operating on the VPS:
1. Prerequisites & DNS verification (`dig +short nos.tccodes.com.br`, `docker network ls` checking Traefik network).
2. Generating `.env` from `.env.example` using `openssl rand -hex 32` for `SESSION_SECRET`, `ENCRYPTION_KEY`, `POSTGRES_PASSWORD`, `OWNTRACKS_TOKEN_THIAGO`, `OWNTRACKS_TOKEN_NATHALY`, and `docker compose run --rm app npm run generate-vapid` for VAPID keys.
3. External credentials checklist:
   - Gemini API Key (`GEMINI_API_KEY`) + note on Google Search Grounding quota/billing for real local restaurant recommendations.
   - Google Cloud OAuth 2.0 Consent Screen & Credentials: scopes `calendar.calendarlist.readonly`, `calendar.freebusy`, `calendar.events` and exact callback URI `https://nos.tccodes.com.br/api/calendar/google/callback`.
   - Optional `ANDROID_ASSETLINKS_JSON` setup for Thiago's Galaxy S PWAPK (TWA).
4. Build, migrate, seed, and start commands (`docker compose up -d --build`, `docker compose exec app npm run db:seed`).
5. Verification & smoke-test commands (`curl -fsS https://nos.tccodes.com.br/api/health`, checking `200`, checking `401` on `/api/auth/me`, checking `manifest.webmanifest`).
6. Day-2 operations: server-only password reset command (`docker compose exec app npm run reset-password -- --user <thiago|nathaly> --password "<nova_senha>"`), PostgreSQL `pg_dump` + `/app/uploads` tar backup & restore, safe updates (`git pull && docker compose up -d --build`).

- [ ] **Step 3: Validate `docker-compose.yml`, full workspace test/build suite, and Docker image build**

Run:
1. `npm test; npm run typecheck; npm run build`
2. `docker compose --env-file .env.example config > $null` (verifies valid Compose YAML & Traefik labels)
3. `docker build -t nos-app:phase0-test .` (verifies multi-stage Dockerfile builds cleanly end-to-end)

Expected: All tests pass, all TypeScript checks pass, compose config validates with exit code 0, and Docker image builds cleanly.

- [ ] **Step 4: Commit**

```bash
git add .dockerignore Dockerfile docker-compose.yml DEPLOY.md
git commit -m "ops: add multi-stage Dockerfile, Traefik docker-compose, and agent DEPLOY.md"
```
