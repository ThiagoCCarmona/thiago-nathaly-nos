# Nós (`nos.tccodes.com.br`) — Phase 4: Security Hardening, Visual Audit, Code-Splitting & VPS Release Readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden production security headers (CSP/HSTS/Referrer-Policy/Permissions-Policy), expired-session cleanup, and uniform pt-BR `429` rate-limit responses; perform the Phase 4 visual/accessibility/performance audit and polish pass (route-level code-splitting eliminating the `> 500 kB` chunk warning, mobile wake WebSocket reconnect, Leaflet dark popup accessibility, browser surface theming, clean zero-noise test output); and finalize repository cleanliness (`README.md`, updated `DEPLOY.md`, `.gitignore`) with end-to-end Docker release verification so the repo is ready to push to GitHub and deploy via an agent on the VPS.

**Architecture:** Adds an encapsulated Fastify security-headers plugin (`security-headers.plugin.ts`), shared pt-BR rate-limit response helper (`lib/rate-limit.ts`), periodic expired-session pruning in `AuthService` + `server.ts`, route-level `React.lazy` code-splitting with `<Suspense>` in `App.tsx`, targeted UI/a11y/PWA polish across `global.css`, `RealtimeContext.tsx`, `MapaPage.tsx`, `NosPage.tsx`, `SacPage.tsx`, and `NotificationsPage.tsx`, plus GitHub/VPS operational documentation (`README.md`, `DEPLOY.md`, `.gitignore`).

**Tech Stack:** TypeScript 5.8, Fastify 5, `@fastify/rate-limit`, Drizzle ORM + PostgreSQL 16, React 19 (`React.lazy` + `Suspense`), Vite 6 + `vite-plugin-pwa`, Tailwind CSS v4, Vitest 3, Testing Library, Docker (`node:22-slim`).

**Spec:** [docs/superpowers/specs/2026-12-28-nos-couple-app-design.md](../specs/2026-12-28-nos-couple-app-design.md)

---

## Global Constraints

- **Domain:** `nos.tccodes.com.br`.
- **Security Headers & CSP Compatibility:**
  - Every HTTP response sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`, and `Content-Security-Policy` allowing `'self'`, Google Fonts (`https://fonts.googleapis.com` styles, `https://fonts.gstatic.com` fonts), CartoDB Dark Matter Leaflet tiles (`https://*.basemaps.cartocdn.com` in `img-src` and `connect-src`), `data:`/`blob:` images for avatar crop/previews, `ws:`/`wss:` for `/api/ws`, `worker-src 'self'`, `manifest-src 'self'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, `object-src 'none'`.
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains` is emitted ONLY when `env.NODE_ENV === 'production'`.
- **Zero Public Registration & Server-Only Password Reset:** Never add signup or forgot-password endpoints; keep initial accounts (`thiago`, `nathaly`) seeded strictly via `SEED_THIAGO_PASSWORD` / `SEED_NATHALY_PASSWORD` in `.env` (never committed secrets) and password reset exclusively via CLI (`docker compose exec -T app npm run reset-password -- --user <thiago|nathaly> --password '<nova_senha>'`).
- **Visual Direction (`DESIGN.md` Neon Suave OLED + `impeccable` craft floor + `ui-ux-pro-max`):** `#050507` canvas, `#101015` surface, `#181822` elevated, `#FF4D94` primary pink with `#050507` dark ink on solid fills, `#FF85B8` / `#7DD3FC` / `#6EE7B7` accessible colored text, neutral high-contrast `role="alert"` banners (never pink), `>= 44×44px` tap targets, `16px` input floor, `>= 11px` text floor, `lucide-react` icons only, zero `window.confirm`, zero `dangerouslySetInnerHTML`, zero emojis as UI chrome, themed `::selection`/`caret-color`/`scrollbar-color`, `prefers-reduced-motion` honored.
- **PWA & Bundle Discipline:** Route-level `React.lazy` chunks MUST keep the initial JS chunk well below `500 kB` (eliminating Vite's chunk-size warning) AND keep `apps/web/dist/sw.js` Workbox precache strictly duplicate-free (`DUPES=0`) while preserving offline navigation fallback!
- **GitHub & VPS Repo Hygiene:** `.gitignore` ignores `.env`, `.env.local`, `.impeccable/`, `.superpowers/`, `node_modules/`, `dist/`, `uploads/`, `backups/`, `coverage/`, `*.tsbuildinfo`. No secrets or `.env` files exist in git history or working tree.

## Review Focus

1. **CSP non-breakage & HSTS scoping:** CSP must permit CartoDB Dark Matter tiles (`https://*.basemaps.cartocdn.com`), Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`), `blob:`/`data:` avatar crop images, `ws:`/`wss:`, and Service Worker (`worker-src 'self'`), while blocking `object-src 'none'` and `frame-ancestors 'none'`; HSTS must ONLY be sent in `production` (never `development`/`test`). *(Pinned in Task 1)*
2. **Cross-module privacy boundary regression gate:** Unauthenticated requests to EVERY private route across Phases 0–3 (`/api/auth/me`, `/api/posts`, `/api/timeline`, `/api/counters`, `/api/avatars/profiles`, `/api/chat/messages`, `/api/notifications/history`, `/api/location/overview`, `/api/ideas`, `/api/sac/tickets`, `/api/calendar/month`, `/api/goals`, `/api/widget/tokens`, `/api/widget/summary`, and private media scopes) must return `401`, and public showcase `/` must expose zero private fields. *(Pinned in Task 1)*
3. **Expired-session cleanup safety & graceful shutdown:** `deleteExpiredSessions(now)` removes ONLY rows with `expiresAt <= now` while preserving valid sessions, and the periodic `setInterval` in `server.ts` is `.unref()`'d and cleared on `SIGINT`/`SIGTERM` so tests/containers exit cleanly. *(Pinned in Task 1)*
4. **Lazy-loaded routes, PWA precache uniqueness & standalone `.otrc` error resilience:** Lazy routes in `App.tsx` resolve cleanly under `<Suspense>` without breaking any existing navigation/route tests, Vite emits zero `> 500 kB` chunk warnings with `0` duplicate SW precache entries, and downloading `.otrc` on `MapaPage` handles `503` inline via neutral `role="alert"` instead of trapping standalone iOS/Android PWAs on a raw JSON page. *(Pinned in Task 2)*
5. **Agent-executable VPS docs & clean Docker release image:** `DEPLOY.md`, `README.md`, `.env.example`, and `docker-compose.yml` match every env var in `env.ts`, all 4 SQL migrations (`0000`..`0003`), all 4 compiled CLIs (`migrate.js`, `seed.js`, `reset-password.js`, `generate-vapid.js`), and all runtime dependencies inside `nos-app:release-check`. *(Pinned in Task 3)*

---

## File Structure Map

```text
.gitignore                                            # Add .impeccable/ for clean GitHub repo
README.md                                             # Complete GitHub README in pt-BR linking DEPLOY.md, DESIGN.md, PRODUCT.md
DEPLOY.md                                             # Update to full Phases 0–3 VPS agent deployment runbook + Google Testing 7-day note

apps/api/src/
├── plugins/
│   └── security-headers.plugin.ts                    # Global CSP, HSTS (prod), X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy
├── lib/
│   └── rate-limit.ts                                 # Shared pt-BR 429 errorResponseBuilder helper
├── services/
│   ├── auth.service.ts                               # Add deleteExpiredSessions(now?) to AuthRepository & AuthService
│   ├── auth.service.test.ts                          # Test expired-session pruning preserving active sessions
│   └── auth.test-helpers.ts                          # Implement deleteExpiredSessions in in-memory repo
├── routes/
│   ├── auth.routes.ts                                # Wire shared pt-BR 429 errorResponseBuilder
│   ├── posts.routes.ts                               # Wire shared pt-BR 429 errorResponseBuilder
│   ├── push.routes.ts                                # Wire shared pt-BR 429 errorResponseBuilder
│   ├── location.routes.ts                            # Wire shared pt-BR 429 errorResponseBuilder
│   ├── ideas.routes.ts                               # Wire shared pt-BR 429 errorResponseBuilder
│   ├── sac.routes.ts                                 # Wire shared pt-BR 429 errorResponseBuilder
│   └── security-hardening.test.ts                    # Cross-module security headers, pt-BR 429, and full-surface 401 privacy audit tests
├── app.ts                                            # Register securityHeadersPlugin globally
└── server.ts                                         # Schedule unref'd periodic expired-session cleanup + clean clearInterval on shutdown

apps/web/src/
├── styles/global.css                                 # Theme ::selection, caret-color, scrollbar-color; Leaflet dark 44×44 popup close & tooltip arrow
├── context/RealtimeContext.tsx + .test.tsx           # Immediate WS reconnect on visibilitychange (visible) & online; user?.id dep & Array.from(handlers)
├── App.tsx + App.test.tsx                            # React.lazy code-splitting + <Suspense> for private pages (eliminating >500kB chunk warning)
├── pages/
│   ├── MapaPage.tsx + MapaPage.test.tsx              # Standalone-safe .otrc Blob download with inline 503 role="alert" (preserving download UX)
│   ├── NosPage.tsx                                   # Responsive 320px tab padding/scroll safety
│   ├── SacPage.tsx                                   # Responsive 320px tab padding/scroll safety
│   ├── NotificationsPage.tsx                         # Tablet grid-cols-4 lg:grid-cols-8 + skip VAPID fetch when supportState !== 'ready'
│   └── AgendaPage.test.tsx                           # Clean navigation redirect stub eliminating jsdom stderr noise
```

---

### Task 1: Backend Security Hardening — Security Headers (CSP/HSTS), Expired-Session Pruning, Uniform pt-BR Rate-Limit Errors & Privacy Audit Suite (`apps/api`)

**Files:**
- Create: `apps/api/src/plugins/security-headers.plugin.ts`
- Create: `apps/api/src/lib/rate-limit.ts`
- Modify: `apps/api/src/services/auth.service.ts`, `apps/api/src/services/auth.test-helpers.ts`, `apps/api/src/services/auth.service.test.ts`
- Modify: `apps/api/src/routes/auth.routes.ts`, `posts.routes.ts`, `push.routes.ts`, `location.routes.ts`, `ideas.routes.ts`, `sac.routes.ts`
- Modify: `apps/api/src/app.ts` & `apps/api/src/server.ts`
- Test: `apps/api/src/routes/security-hardening.test.ts`

**Interfaces:**
- Consumes: `AppEnv`, `buildApp`, `AuthService`, all Phase 0–3 route plugins.
- Produces:
  - `securityHeadersPlugin` (`apps/api/src/plugins/security-headers.plugin.ts`): skip-override Fastify plugin adding `onSend` security headers (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`, and `Strict-Transport-Security: max-age=31536000; includeSubDomains` strictly when `env.NODE_ENV === 'production'`).
  - `ptBrRateLimitErrorResponseBuilder` (`apps/api/src/lib/rate-limit.ts`): returns `{ statusCode: 429, error: 'Muitas tentativas em sequência. Aguarde um instante e tente novamente.' }` used across all 6 rate-limited route files.
  - `AuthRepository.deleteExpiredSessions(now: Date): Promise<number>` and `AuthService.cleanupExpiredSessions(now?: Date): Promise<number>`, scheduled in `server.ts` with a 6-hour `.unref()` interval + startup sweep + `clearInterval` on graceful shutdown.

- [ ] **Step 1: Write failing tests in `apps/api/src/routes/security-hardening.test.ts` and `apps/api/src/services/auth.service.test.ts` (Review Focus #1, #2 & #3)**

Pin explicitly:
- `security-hardening.test.ts`:
  - `GET /api/health` in `development`/`test` emits `Content-Security-Policy` (containing `default-src 'self'`, `basemaps.cartocdn.com`, `fonts.googleapis.com`, `fonts.gstatic.com`, `worker-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and omits `Strict-Transport-Security`.
  - In `NODE_ENV: 'production'`, emits `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
  - Exceeding rate limit on `/api/auth/login` and `/api/ideas/generate` returns HTTP `429` with pt-BR `{ error: 'Muitas tentativas em sequência. Aguarde um instante e tente novamente.' }`.
  - Full-surface unauthenticated `401` audit across ALL 14 private API route groups (`/api/auth/me`, `/api/posts`, `/api/timeline`, `/api/counters`, `/api/avatars/profiles`, `/api/chat/messages`, `/api/notifications/history`, `/api/location/overview`, `/api/ideas`, `/api/sac/tickets`, `/api/calendar/month`, `/api/goals`, `/api/widget/tokens`, `/api/widget/summary`) + verifying `/api/public/showcase` exposes zero private avatar/secret/location/SAC fields!
- `auth.service.test.ts`:
  - `cleanupExpiredSessions(now)` deletes expired sessions (`expiresAt <= now`) and returns the exact deleted count while keeping active sessions valid.

- [ ] **Step 2: Run tests to verify RED**

Run: `npm test --workspace=@nos/api -- src/routes/security-hardening.test.ts src/services/auth.service.test.ts`
Expected: FAIL because `security-headers.plugin.ts` and `cleanupExpiredSessions` do not exist yet.

- [ ] **Step 3: Implement `security-headers.plugin.ts`, `lib/rate-limit.ts`, `deleteExpiredSessions`/`cleanupExpiredSessions`, wire into all 6 rate-limited routes, `app.ts`, and `server.ts`**

Ensure existing rate-limit tests in `auth.routes.test.ts`, `posts.routes.test.ts`, `push.routes.test.ts`, `location.routes.test.ts`, `ideas.routes.test.ts`, and `sac.routes.test.ts` remain 100% green!

- [ ] **Step 4: Run full `@nos/api` test suite & typecheck to verify GREEN**

Run: `npm test --workspace=@nos/api; npm run typecheck --workspace=@nos/api`
Expected: All API tests pass, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src
git commit -m "feat(api): add CSP/HSTS security headers, expired-session cleanup, pt-BR rate limits, and privacy audit tests"
```

---

### Task 2: Frontend Visual Craft, Accessibility, Mobile Wake Reconnect & Route Code-Splitting (`apps/web`)

**Files:**
- Modify: `apps/web/src/styles/global.css` (browser surfaces `::selection`, `caret-color`, `scrollbar-color`; Leaflet dark `44×44px` `.leaflet-popup-close-button` & dark `.leaflet-tooltip-top:before`)
- Modify: `apps/web/src/context/RealtimeContext.tsx` & `apps/web/src/context/RealtimeContext.test.tsx` (immediate wake reconnect on `visibilitychange` visible & `window` `online`, `[user?.id]` dep, `Array.from(handlers)`)
- Modify: `apps/web/src/App.tsx` & `apps/web/src/App.test.tsx` (`React.lazy` + `<Suspense>` for heavy private pages so main bundle stays `< 500 kB`)
- Modify: `apps/web/src/pages/MapaPage.tsx` & `apps/web/src/pages/MapaPage.test.tsx` (standalone-safe `.otrc` Blob download with neutral `role="alert"` on `503`)
- Modify: `apps/web/src/pages/NosPage.tsx`, `apps/web/src/pages/SacPage.tsx`, `apps/web/src/pages/NotificationsPage.tsx` (mobile `320px` tablist overflow safety, `grid-cols-4 lg:grid-cols-8` tablet icon grid, skip VAPID fetch when `supportState !== 'ready'`)
- Modify: `apps/web/src/pages/AgendaPage.test.tsx` (clean navigation redirect stub so test stderr is 100% pristine!)

**Interfaces:**
- Consumes: Existing React routes, `RealtimeContext`, `MapaPage`, `AgendaPage`, `GoogleCalendarSettingsCard`, `DESIGN.md` tokens (`--nos-*`).
- Produces:
  - Code-split production bundle in `apps/web/dist/assets/` with **zero** chunks exceeding Vite's `500 kB` threshold and **zero** duplicate Workbox precache entries in `apps/web/dist/sw.js`.
  - Mobile-resilient `RealtimeProvider` reconnecting immediately on `visibilitychange` (`visible`) and `online` events.
  - Standalone-safe `.otrc` download button on `MapaPage` that fetches `/api/location/owntracks-config`, triggers a Blob download with `nos-<username>.otrc` when `200`, and renders a neutral `role="alert"` inline if `503` (instead of trapping iPhone standalone PWA on a raw JSON error page!).
  - Clean `impeccable` craft-floor & `ui-ux-pro-max` verified CSS/UI with zero stderr noise in Vitest.

- [ ] **Step 1: Write/update failing tests in `RealtimeContext.test.tsx`, `MapaPage.test.tsx`, and `AgendaPage.test.tsx` (Review Focus #4)**

Pin explicitly:
- `RealtimeContext.test.tsx`: when socket is closed in reconnect backoff, firing `document` `visibilitychange` (`visibilityState = 'visible'`) OR `window` `'online'` immediately triggers a new WebSocket connection without waiting out the 30s backoff!
- `MapaPage.test.tsx`: clicking the `.otrc` download control fetches `/api/location/owntracks-config`; on `200` triggers Blob download (`nos-thiago.otrc`); on `503` renders a neutral high-contrast `role="alert"` without navigating away!
- `AgendaPage.test.tsx`: stub/spy redirect cleanly on the reconnect test so Vitest stderr has zero `Not implemented: navigation` output.

- [ ] **Step 2: Run targeted web tests to verify RED**

Run: `npm test --workspace=@nos/web -- src/context/RealtimeContext.test.tsx src/pages/MapaPage.test.tsx`
Expected: FAIL on new wake-reconnect and standalone `.otrc` `503` tests.

- [ ] **Step 3: Implement all Task 2 visual craft, code-splitting, wake reconnect, and accessibility improvements**

Also audit `apps/web/src` via static search confirming:
- 0 `window.confirm` / `window.alert`
- 0 `dangerouslySetInnerHTML` / `innerHTML`
- 0 `text-[10px]` / `text-[9px]` / `text-[8px]` (respects `>= 11px` floor)
- 0 pink `role="alert"` banners

- [ ] **Step 4: Run full `@nos/web` tests, typecheck, and Vite production build + PWA precache check (Review Focus #4)**

Run: `npm test --workspace=@nos/web; npm run typecheck --workspace=@nos/web; npm run build --workspace=@nos/web`
Expected: All web tests pass with ZERO stderr/act warnings, 0 TS errors, Vite build emits ZERO `> 500 kB` chunk-size warnings, and `apps/web/dist/sw.js` has `DUPES=0`.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): add route code-splitting, wake WS reconnect, standalone-safe .otrc download, and visual/a11y polish"
```

---

### Task 3: Production Docs (`README.md`, `DEPLOY.md`), GitHub Repo Cleanliness (`.gitignore`) & Full Docker Release Verification

**Files:**
- Modify: `.gitignore` (add `.impeccable/`)
- Create: `README.md` (pt-BR GitHub landing doc covering architecture, modules, local dev, initial credentials & server-only password reset, link to `DEPLOY.md`)
- Modify: `DEPLOY.md` (update to complete v1 / Phases 0–3 agent-executable VPS deployment runbook, including all 4 migrations `0000`..`0003`, Google OAuth Testing 7-day refresh-token note, Gemini Search Grounding note, expanded smoke tests across `/api/health`, `/api/auth/me`, `/api/ideas`, `/api/sac/tickets`, `/api/calendar/month`, `/api/widget/summary`, CSP/HSTS header check, and password reset CLI)
- Verify: `.env.example` & `docker-compose.yml` alignment against `apps/api/src/config/env.ts`

**Interfaces:**
- Consumes: `apps/api/src/config/env.ts`, `docker-compose.yml`, `Dockerfile`, `.env.example`, `apps/api/drizzle/meta/_journal.json`, `apps/api/package.json`.
- Produces:
  - Clean, GitHub-ready repository with zero untracked junk (`git status --short` completely empty), clear `README.md`, and deterministic agent-ready `DEPLOY.md`.
  - Verified production Docker image `nos-app:release-check` confirming all 6 native/runtime dependencies (`sharp`, `@fastify/websocket`, `web-push`, `@google/genai`, `@googleapis/calendar`, `google-auth-library`), all 4 migrations (`0000`..`0003`), and all 4 compiled CLI scripts (`migrate.js`, `seed.js`, `reset-password.js`, `generate-vapid.js`).

- [ ] **Step 1: Update `.gitignore`, create `README.md`, and update `DEPLOY.md` (and verify `.env.example` parity with `env.ts`)**

Cross-check every single env var in `apps/api/src/config/env.ts` against `.env.example` and `DEPLOY.md`. Never put real credentials or `.env` files in the repo.

- [ ] **Step 2: Run full final verification suite across workspaces, Compose, and Docker (Review Focus #5)**

Run:
1. `npm test` (all 3 workspaces — confirm 0 failures and pristine stderr)
2. `npm run typecheck` (all 3 workspaces + `tsconfig.sw.json`)
3. `npm run build` (all 3 workspaces — confirm 0 Vite `> 500 kB` chunk warnings and `SW_PRECACHE_DUPS=0`)
4. `POSTGRES_PASSWORD=check docker compose config > /dev/null` (via PowerShell env scope)
5. `docker build -t nos-app:release-check .`
6. `docker run --rm nos-app:release-check node -e "import('node:fs').then(async (fs) => { await Promise.all([import('sharp'), import('@fastify/websocket'), import('web-push'), import('@google/genai'), import('@googleapis/calendar'), import('google-auth-library')]); const migs = fs.readdirSync('/app/apps/api/drizzle').filter((f) => f.endsWith('.sql')).sort(); const clis = fs.readdirSync('/app/apps/api/dist/cli').filter((f) => f.endsWith('.js')).sort(); console.log('RELEASE_CHECK_OK', JSON.stringify({ migs, clis })); })"`

Expected: All 6 checks exit `0`, printing `RELEASE_CHECK_OK` with all 4 `.sql` migrations (`0000`..`0003`) and all 4 compiled CLI scripts (`generate-vapid.js`, `migrate.js`, `reset-password.js`, `seed.js`).

- [ ] **Step 3: Commit**

```bash
git add .gitignore README.md DEPLOY.md .env.example
git commit -m "docs(release): finalize README, agent-ready VPS DEPLOY runbook, and GitHub repo hygiene"
```
