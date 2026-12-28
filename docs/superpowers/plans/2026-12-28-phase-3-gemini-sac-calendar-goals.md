# Nós (`nos.tccodes.com.br`) — Phase 3: Gemini Ideas Hub, SAC do Casal, Couple Calendar & Goals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the Ideas Hub (Dates, Places to Eat, Gift Wishlists, strictly private Secret Gift Mode, animated Randomizer/Sorteador, and Gemini AI generator with Google Search Grounding for real local restaurants), the formal meme-style SAC do Casal (Gemini triage bot, sequential `SAC-YYYY-NNNN` protocols, Improvement Areas, AI-assisted replies, and complainant status lifecycle), the Couple Calendar with Google Calendar OAuth2 (`freeBusy` common free windows + dual-calendar event sync + graceful local fallback), Couple Goals (with checklist progress & Timeline promotion), and the revocable-token Widget Summary API (`GET /api/widget/summary`).

**Architecture:** Extends the merged Phase 0–2 TypeScript monorepo (`packages/shared`, `apps/api`, `apps/web`) with Drizzle migration `0003_phase3_gemini_sac_calendar_goals.sql`, a centralized `@google/genai` service (`gemini.service.ts`), a modular `@googleapis/calendar` + `google-auth-library` client with AES-256-GCM encrypted refresh tokens (`ENCRYPTION_KEY`), 5 cohesive domain services/route groups (`ideas`, `sac`, `calendar`, `goals`, `widget`), and focused Neon Suave OLED React views under tabbed `/app/nos` (`Linha do Tempo | Ideias | Metas`) and `/app/hub` (`/app/hub/sac`, `/app/hub/agenda`, live Hub links, and Widget API token management).

**Tech Stack:** TypeScript 5.8, Zod 3, Fastify 5, Drizzle ORM + PostgreSQL 16, `@google/genai`, `@googleapis/calendar`, `google-auth-library`, React 19, Tailwind CSS v4, `lucide-react`, Vitest 3, Testing Library, Docker (`node:22-slim`).

**Spec:** [docs/superpowers/specs/2026-12-28-nos-couple-app-design.md](../specs/2026-12-28-nos-couple-app-design.md)

---

## Global Constraints

- **Domain & OAuth Callback:** `nos.tccodes.com.br`; default Google OAuth callback `https://nos.tccodes.com.br/api/calendar/google/callback`.
- **Strict Authentication & Privacy Isolation:**
  - ALL `/api/ideas/*`, `/api/sac/*`, `/api/calendar/*`, `/api/goals/*`, and `/api/widget/tokens*` endpoints require `requireAuth` (`401` unauthenticated). `GET /api/calendar/google/callback` verifies both the active authenticated session AND an HMAC-SHA256 signed, expiring `state` bound to `authUser.id`.
  - **Secret Gift Mode (`isSecret = true`):** Allowed ONLY on `category = 'gift'`. EVERY read, list, update, delete, randomizer, calendar link, widget summary, and Gemini prompt query MUST filter/enforce `ownerUserId === currentUser.id`. Accessing another user's secret idea by ID returns `404` (never `403` and never leaks existence).
  - **Google Calendar `freeBusy` privacy:** Personal/work calendar event titles are NEVER read or returned — only anonymized busy intervals used to compute common free windows (`free_all_day`, `free_couple_window`, `couple_event`, `busy`).
  - **OAuth Token Security:** Google `refresh_token` is ALWAYS encrypted via `encryptSecret(token, env.ENCRYPTION_KEY)` (AES-256-GCM) before storage and NEVER returned to any API client.
  - **Widget Tokens (`GET /api/widget/summary`):** Raw token is shown ONLY once upon creation; PostgreSQL stores SHA-256 hex `tokenHash` only. Endpoint accepts either `Authorization: Bearer <token>` (non-revoked) or authenticated session cookie, and NEVER returns secret gifts, GPS coordinates, or SAC private transcripts.
- **Gemini AI Contracts (`@google/genai`, default `GEMINI_MODEL = 'gemini-2.5-flash'`):**
  - **Food (`category: 'food'`):** Uses `couple_settings.regionCity` + saved non-secret food preferences + filters with **Google Search Grounding** (`tools: [{ googleSearch: {} }]`) to recommend 3–5 **real local places** with verified `http:`/`https:` grounding source links.
  - **Dates (`category: 'date'`):** Conceptual suggestions via structured JSON (no external grounding) using saved couple dates/tags + filters.
  - **Gifts (`category: 'gift'`):** Structured JSON using target partner's non-secret wishlist + shared non-secret likes (ZERO secret items from either partner), ready to save straight into the requester's Secret Mode.
  - **SAC Triage & AI Reply:** Formal meme-style corporate ombudsman persona in pt-BR; structured JSON triage outputs `{ reply, readyToConfirm, missingFields, draft }`; AI reply supports 3 tones (`formal_meme`, `carinhosa`, `desculpas_pratico`).
  - Missing `GEMINI_API_KEY` or upstream error returns clean pt-BR `503` without leaking credentials.
- **Visual Direction (`Neon Suave` OLED iOS-Native per `DESIGN.md`):** `#050507` canvas, `#101015` surface, `#181822` elevated, `#FF4D94` primary pink with `#050507` dark ink on solid neon fills, `#FF85B8` / `#7DD3FC` / `#6EE7B7` accessible colored text on dark surfaces, neutral high-contrast `role="alert"` error banners (never pink for errors), `Space Grotesk` + `Inter` (`tabular-nums`), min `44×44px` tap targets, `16px` input floor, text floor `>= 11px`, `env(safe-area-inset-*)`, `lucide-react` icons only (zero emojis as UI icons), inline delete confirmations (zero `window.confirm`), respect `prefers-reduced-motion`.
- **Docker Packaging Discipline:** All new API runtime packages (`@google/genai`, `@googleapis/calendar`, `google-auth-library`) live in `apps/api/package.json` `dependencies` (available in `--omit=dev`); test helpers stay named `*.test-helpers.ts` (excluded by `apps/api/tsconfig.json`); migration lives in `apps/api/drizzle/0003_phase3_gemini_sac_calendar_goals.sql`.

## Review Focus

1. **Secret Gift isolation across every surface:** A secret gift created by Thiago must never appear in Nathaly's `GET /api/ideas`, must return `404` on `PATCH`/`DELETE /api/ideas/:id` by Nathaly, must never be picked by `POST /api/ideas/randomize`, must be rejected when linked via `POST /api/calendar/events` (`linkedIdeaId`), must never appear in `GET /api/widget/summary`, and must never enter the prompt sent to Gemini when Nathaly calls `POST /api/ideas/generate` (`category: 'gift'`). *(Pinned in Task 2, Task 4 & Task 5)*
2. **SAC role authorization & concurrent protocol uniqueness:** Respondent calling `PATCH /api/sac/tickets/:id/status` receives `403`; complainant calling `POST /api/sac/tickets/:id/ai-reply` receives `403`; respondent replying while `ABERTA` or `AINDA_PRECISA_MELHORAR` transitions status to `RESPONDIDA` + logs `sac_status_history`; concurrent ticket creations generate strictly unique sequential `SAC-YYYY-NNNN` codes. *(Pinned in Task 3)*
3. **Google OAuth CSRF `state`, encryption at rest & dual-sync fault tolerance:** `GET /api/calendar/google/callback` rejects tampered, expired, or wrong-user `state` (`400`/`403`); stored `encryptedRefreshToken` starts with `gcm$` and never contains plaintext; month availability and event CRUD work cleanly with 0 or 1 Google accounts connected, and a Google API failure for one partner never rolls back the local couple event or breaks the request (returns non-fatal `syncWarnings`). *(Pinned in Task 4)*
4. **Gemini unavailability resilience & URL sanitization:** Missing `GEMINI_API_KEY` or upstream error returns clean pt-BR `503` (never leaks key); `generateFoodSuggestions` strips/rejects `javascript:` and `data:` URLs, retaining only valid `http:`/`https:` links; frontend surfaces neutral high-contrast `role="alert"` banners without discarding user input. *(Pinned in Task 2, Task 6 & Task 7)*
5. **Goal timeline promotion idempotency, Widget token revocation & WAI-ARIA tab resilience:** Promoting a non-completed goal returns `400` and promoting an already-promoted goal returns `409`; revoking a widget token immediately makes `GET /api/widget/summary` return `401`; `NosPage`, `SacPage`, and `AgendaPage` suppress empty states on load errors, expose retry buttons, and keep WAI-ARIA tab panels accessible. *(Pinned in Task 5, Task 6, Task 7 & Task 8)*

---

## File Structure Map

```text
packages/shared/src/
├── index.ts                                          # Re-export Phase 3 contracts
├── phase3.ts                                         # Zod schemas, DTOs, computeGoalProgress, classifyCalendarDay, SAC transition rules
└── phase3.test.ts

apps/api/
├── package.json                                      # Add @google/genai, @googleapis/calendar, google-auth-library
├── drizzle/
│   ├── 0003_phase3_gemini_sac_calendar_goals.sql     # ideas, sac_tickets, sac_messages, sac_status_history, google_integrations, couple_events, manual_busy_days, goals, goal_steps, widget_tokens
│   └── meta/_journal.json + 0003_snapshot.json
├── src/
│   ├── config/
│   │   ├── env.ts                                    # Parse GEMINI_API_KEY, GEMINI_MODEL, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI
│   │   └── env.test.ts
│   ├── db/schema.ts                                  # Extend with 10 Phase 3 tables
│   ├── services/
│   │   ├── gemini.service.ts                         # @google/genai wrapper (Food Search Grounding, Dates, Gifts, SAC Triage, SAC AI Reply)
│   │   ├── gemini.service.test.ts
│   │   ├── ideas.service.ts                          # Ideas CRUD, strict Secret Mode isolation, Randomizer, Gemini dispatch
│   │   ├── ideas.test-helpers.ts
│   │   ├── sac.service.ts                            # SAC triage, atomic SAC-YYYY-NNNN protocols, Improvement Areas, AI reply, status lifecycle
│   │   ├── sac.test-helpers.ts
│   │   ├── google-calendar.client.ts                 # OAuth2Client + signed CSRF state + @googleapis/calendar wrapper
│   │   ├── calendar.service.ts                       # OAuth lifecycle, 5-min freeBusy cache, common free windows, manual busy days, dual-sync couple events
│   │   ├── calendar.test-helpers.ts
│   │   ├── goals.service.ts                          # Goals & checklist steps CRUD, progress calculation, Timeline promotion
│   │   ├── goals.test-helpers.ts
│   │   ├── widget.service.ts                         # Revocable widget token lifecycle + GET /api/widget/summary aggregator
│   │   └── widget.test-helpers.ts
│   ├── routes/
│   │   ├── ideas.routes.ts + ideas.routes.test.ts
│   │   ├── sac.routes.ts + sac.routes.test.ts
│   │   ├── calendar.routes.ts + calendar.routes.test.ts
│   │   ├── goals.routes.ts + goals.routes.test.ts
│   │   └── widget.routes.ts + widget.routes.test.ts
│   ├── app.ts                                        # Register Phase 3 routes
│   └── server.ts                                     # Wire Gemini + Phase 3 PG repos/services

apps/web/src/
├── components/
│   ├── TimelineSection.tsx                           # Extracted Timeline tab content from NosPage (keeps existing behavior)
│   ├── IdeasSection.tsx + IdeasSection.test.tsx      # Dates, Food, Gifts, Secret Mode, Randomizer, Gemini Generator
│   ├── GoalsSection.tsx + GoalsSection.test.tsx      # Shared Goals, checklist steps, progress bar, promote-to-Timeline
│   └── GoogleCalendarSettingsCard.tsx                # Google OAuth connect/disconnect, calendar selection, couple free windows
├── pages/
│   ├── NosPage.tsx + NosPage.test.tsx                # WAI-ARIA tabbed hub: Linha do Tempo | Ideias | Metas (?tab=...)
│   ├── SacPage.tsx + SacPage.test.tsx                # /app/hub/sac: Triage Bot, Meus Protocolos, Pontos de Melhoria + AI Reply
│   ├── AgendaPage.tsx + AgendaPage.test.tsx          # /app/hub/agenda: Monthly common-free calendar, day inspector, event form
│   ├── PrivateShellPages.tsx                         # HubPage: convert all 5 "Em breve" items to live links + Widget Tokens card
│   └── App.tsx + App.test.tsx                        # Wire /app/hub/agenda and /app/hub/sac
```

---

### Task 1: Shared Phase 3 Contracts (`@nos/shared`), Env Config & Drizzle Migration `0003` (`apps/api`)

**Files:**
- Create: `packages/shared/src/phase3.ts`
- Test: `packages/shared/src/phase3.test.ts`
- Modify: `packages/shared/src/index.ts`
- Modify: `apps/api/package.json` (add `@google/genai`, `@googleapis/calendar`, `google-auth-library`)
- Modify: `apps/api/src/config/env.ts` & `apps/api/src/config/env.test.ts`
- Modify: `apps/api/src/db/schema.ts`
- Create: `apps/api/drizzle/0003_phase3_gemini_sac_calendar_goals.sql`
- Modify: `apps/api/drizzle/meta/_journal.json` (and create `apps/api/drizzle/meta/0003_snapshot.json`)

**Interfaces:**
- Consumes: `usernameSchema`, `isoDateSchema`, `CoupleUsername` (`packages/shared/src/auth.ts`, `memories.ts`, `constants.ts`); existing Drizzle tables (`users`, `timelineItems`) in `apps/api/src/db/schema.ts`.
- Produces:
  - In `packages/shared/src/phase3.ts` (re-exported from `packages/shared/src/index.ts`):
    - **Ideas:** `ideaCategorySchema` (`'date' | 'food' | 'gift'`), `budgetTierSchema` (`'$' | '$$' | '$$$'`), `ideaStatusSchema` (`'pending' | 'done'`), `ideaSourceSchema` (`'manual' | 'gemini'`), `createIdeaSchema` (rejects `isSecret: true` when `category !== 'gift'`, trims/normalizes tags max 8, validates optional `http(s):` URL), `updateIdeaSchema`, `ideaDtoSchema`, `randomizeIdeasSchema`, `generateIdeasSchema` (discriminated or category-checked with optional `cuisine`, `mood`, `occasion`, `budgetTier`, `setting`, `targetUsername`), `geminiIdeaSuggestionSchema` (`title`, `notes`, `neighborhood`, `budgetTier`, `tags`, `url`, `sources: { title, url }[]`).
    - **SAC:** `sacCategorySchema` (`'atencao_carinho' | 'comunicacao' | 'pontualidade' | 'ciumes' | 'combinados' | 'outro'`), `sacSeveritySchema` (`'leve' | 'moderado' | 'grave' | 'critico'`), `sacStatusSchema` (`'ABERTA' | 'RESPONDIDA' | 'RESOLVIDA' | 'AINDA_PRECISA_MELHORAR' | 'CANCELADA'`), `sacReplyToneSchema` (`'formal_meme' | 'carinhosa' | 'desculpas_pratico'`), `sacTriageTurnSchema`, `sacTriageRequestSchema`, `sacTriageDraftSchema`, `sacTriageResponseSchema`, `createSacTicketSchema`, `createSacMessageSchema`, `updateSacStatusSchema` (`toStatus: 'RESOLVIDA' | 'AINDA_PRECISA_MELHORAR' | 'CANCELADA'`, optional `note`), `requestSacAiReplySchema`, `sacTicketDtoSchema`, `sacMessageDtoSchema`, `sacStatusHistoryDtoSchema`, `sacTicketDetailDtoSchema`, `sacCategorySummarySchema`, `canComplainantTransitionSacStatus(from, to): boolean`.
    - **Calendar:** `hhmmSchema` (`/^([01]\d|2[0-3]):[0-5]\d$/`), `coupleWindowSettingsSchema`, `dayAvailabilityKindSchema` (`'free_all_day' | 'free_couple_window' | 'couple_event' | 'busy'`), `timeIntervalSchema` (`{ start: string; end: string }`), `calendarDaySummarySchema`, `coupleEventDtoSchema`, `createCoupleEventSchema` (validates `endsAt > startsAt`), `updateCoupleEventSchema`, `manualBusyDayInputSchema`, `googleCalendarListItemSchema`, `updateGoogleCalendarPrefsSchema`, `googleCalendarStatusDtoSchema`, `calendarMonthResponseSchema`, `computeFreeIntervals(dayStartMin, dayEndMin, busyIntervals): { startMin, endMin }[]` & `classifyCalendarDay(...)` pure helpers!
    - **Goals:** `goalCategorySchema` (`'viagens' | 'financeiro' | 'experiencias' | 'casa' | 'saude' | 'outros'`), `goalStatusSchema` (`'EM_ANDAMENTO' | 'CONCLUIDA' | 'PAUSADA'`), `createGoalSchema`, `updateGoalSchema`, `createGoalStepSchema`, `updateGoalStepSchema`, `goalStepDtoSchema`, `goalDtoSchema`, `computeGoalProgress(steps, manualProgress, status): number`.
    - **Widget:** `createWidgetTokenSchema`, `widgetTokenDtoSchema`, `widgetTokenCreatedDtoSchema`, `widgetSummaryDtoSchema`.
  - In `apps/api/src/config/env.ts`: `GEMINI_API_KEY?: string`, `GEMINI_MODEL: string` (default `'gemini-2.5-flash'`), `GOOGLE_CLIENT_ID?: string`, `GOOGLE_CLIENT_SECRET?: string`, `GOOGLE_REDIRECT_URI: string` (default `https://${APP_DOMAIN}/api/calendar/google/callback`).
  - In `apps/api/src/db/schema.ts`: 10 new tables (`ideas`, `sacTickets`, `sacMessages`, `sacStatusHistory`, `googleIntegrations`, `coupleEvents`, `manualBusyDays`, `goals`, `goalSteps`, `widgetTokens`) matching `0003_phase3_gemini_sac_calendar_goals.sql` 1:1.

- [ ] **Step 1: Install `@google/genai`, `@googleapis/calendar`, and `google-auth-library` in `apps/api`**

Add `@google/genai`, `@googleapis/calendar`, and `google-auth-library` to `apps/api/package.json` `dependencies` and run `npm install`.

- [ ] **Step 2: Write failing shared contract tests (`packages/shared/src/phase3.test.ts`) and env tests (`apps/api/src/config/env.test.ts`)**

Test in `phase3.test.ts`:
- `createIdeaSchema` rejects `isSecret: true` on `category: 'date'` or `'food'`, accepts `isSecret: true` on `category: 'gift'`, and rejects `javascript:` URLs while accepting `https:` URLs.
- `canComplainantTransitionSacStatus` permits `ABERTA -> CANCELADA`, `RESPONDIDA -> RESOLVIDA | AINDA_PRECISA_MELHORAR | CANCELADA`, `AINDA_PRECISA_MELHORAR -> RESOLVIDA | CANCELADA`, and rejects transitions out of `RESOLVIDA`/`CANCELADA`.
- `computeGoalProgress` returns checklist percentage when steps exist (e.g. 2/3 -> `67`), falls back to `manualProgress` when no steps exist, and returns `100` when `status === 'CONCLUIDA'` with no steps and null manual progress.
- `computeFreeIntervals` & `classifyCalendarDay` distinguish `'free_all_day'` (0 busy minutes all day), `'free_couple_window'` (busy 09:00–17:30, completely free across 18:00–23:00), `'couple_event'` (at least one couple event on that date), and `'busy'` (busy overlaps couple window and no couple event).
- `createCoupleEventSchema` rejects `endsAt <= startsAt`.
Test in `env.test.ts`:
- Defaults `GEMINI_MODEL` to `'gemini-2.5-flash'` and `GOOGLE_REDIRECT_URI` to `'https://nos.tccodes.com.br/api/calendar/google/callback'`; parses optional `GEMINI_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, rejecting invalid `GOOGLE_REDIRECT_URI` non-URL strings.

- [ ] **Step 3: Run shared & env tests to verify RED**

Run: `npm test --workspace=@nos/shared; npm test --workspace=@nos/api -- src/config/env.test.ts`
Expected: FAIL because `phase3.ts` does not exist and new env fields are not parsed.

- [ ] **Step 4: Implement `packages/shared/src/phase3.ts`, re-export in `index.ts`, update `env.ts`, extend `schema.ts`, and generate `0003_phase3_gemini_sac_calendar_goals.sql`**

Ensure `0003_phase3_gemini_sac_calendar_goals.sql` matches every column, FK (`ON DELETE CASCADE` / `SET NULL`), unique constraint (`sac_tickets_protocol_code_unique`, `manual_busy_days_user_date_unique`, `widget_tokens_token_hash_unique`), and index in `schema.ts`. Verify via `drizzle-kit generate` or exact SQL + `_journal.json` + `0003_snapshot.json` parity.

- [ ] **Step 5: Run tests & typecheck to verify GREEN**

Run: `npm test --workspace=@nos/shared; npm test --workspace=@nos/api -- src/config/env.test.ts; npm run typecheck --workspace=@nos/shared; npm run typecheck --workspace=@nos/api`
Expected: PASS, 0 errors.

- [ ] **Step 6: Commit**

```bash
git add packages/shared apps/api/package.json package-lock.json apps/api/src/config apps/api/src/db/schema.ts apps/api/drizzle
git commit -m "feat(shared,api): add Phase 3 contracts, env vars, and Drizzle migration 0003"
```

---

### Task 2: Gemini AI Service (`gemini.service.ts`) & Ideas Hub / Secret Gift Mode / Randomizer API (`apps/api`)

**Files:**
- Create: `apps/api/src/services/gemini.service.ts`
- Test: `apps/api/src/services/gemini.service.test.ts`
- Create: `apps/api/src/services/ideas.service.ts`
- Create: `apps/api/src/services/ideas.test-helpers.ts`
- Create: `apps/api/src/routes/ideas.routes.ts`
- Test: `apps/api/src/routes/ideas.routes.test.ts`

**Interfaces:**
- Consumes: `@google/genai`, `AppEnv` (`GEMINI_API_KEY`, `GEMINI_MODEL`), `ShowcaseRepository.getCoupleSettings()` (for `regionCity`), `requireAuth`, Phase 3 schemas from `@nos/shared`.
- Produces:
  - `GeminiService` (`createGeminiService({ env, generateContentFn? })`):
    - `isConfigured(): boolean`
    - `generateFoodSuggestions(input: { regionCity: string; existingTitles: string[]; existingTags: string[]; cuisine?: string; budgetTier?: BudgetTier; occasion?: string }): Promise<{ suggestions: GeminiIdeaSuggestionDto[]; groundingSources: { title: string; url: string }[] }>` — uses `tools: [{ googleSearch: {} }]`, extracts verified `http(s):` grounding chunks from `candidates[0].groundingMetadata.groundingChunks`, validates/sanitizes all URLs (`http:`/`https:` only, rejecting `javascript:`/`data:`).
    - `generateDateSuggestions(input: { existingTitles: string[]; existingTags: string[]; mood?: string; budgetTier?: BudgetTier; setting?: string; occasion?: string }): Promise<GeminiIdeaSuggestionDto[]>` — structured JSON (`responseMimeType: 'application/json'`), conceptual only (no external Search tool).
    - `generateGiftSuggestions(input: { targetDisplayName: string; targetWishlistTitles: string[]; sharedLikesTags: string[]; occasion?: string; budgetTier?: BudgetTier; style?: string }): Promise<GeminiIdeaSuggestionDto[]>` — structured JSON.
    - `runSacTriageTurn(input: { complainantDisplayName: string; respondentDisplayName: string; turns: SacTriageTurn[]; todayIsoDate: string }): Promise<SacTriageResponseDto>` — formal meme-style corporate ombudsman persona in pt-BR returning structured JSON `{ reply, readyToConfirm, missingFields, draft }`.
    - `generateSacReplyDrafts(input: { respondentDisplayName: string; complainantDisplayName: string; ticket: { protocolCode: string; category: SacCategory; severity: SacSeverity; summary: string; details: string; expectedResolution: string }; tone: SacReplyTone }): Promise<string[]>` — returns 2–3 editable pt-BR drafts.
    - Exports `GeminiConfigError` (`503`) and `GeminiUnavailableError` (`503`).
  - `IdeasService` & `createPgIdeasRepository(db)` + `ideasRoutes(app, { ideasService, generateRateLimit? })`:
    - `GET /api/ideas` (query: `category`, `targetUsername`, `secretOnly`, `status`, `budgetTier`)
    - `POST /api/ideas` (`201 IdeaDto`)
    - `PATCH /api/ideas/:id` (`200 IdeaDto` | `404`)
    - `DELETE /api/ideas/:id` (`200 { ok: true }` | `404`)
    - `POST /api/ideas/randomize` (`200 { selected: IdeaDto | null; poolCount: number }`)
    - `POST /api/ideas/generate` (rate-limited, `200 { category, suggestions, groundingSources, regionCityUsed }`, `400` if `food` and `regionCity` is not configured, `503` if Gemini unconfigured/unavailable)
    - Exposes `findAccessibleIdeaById(id, viewerUserId)` for Calendar `linkedIdeaId` validation in Task 4!

- [ ] **Step 1: Write failing tests in `gemini.service.test.ts` and `ideas.routes.test.ts` (Review Focus #1 & #4)**

Pin explicitly:
- `gemini.service.test.ts`:
  - Throws `GeminiConfigError` (`503`) with safe pt-BR message (never contains API key) when `GEMINI_API_KEY` is unset.
  - `generateFoodSuggestions` invokes `generateContentFn` with `tools: [{ googleSearch: {} }]`, includes `regionCity`, extracts `groundingChunks`, and strips `javascript:` / `data:` URLs while keeping valid `https:` URLs.
  - `generateDateSuggestions` and `generateGiftSuggestions` do NOT pass `googleSearch` tool and parse structured JSON cleanly via Zod; malformed model JSON throws `GeminiUnavailableError` (`503`).
  - `runSacTriageTurn` and `generateSacReplyDrafts` validate structured output shapes.
- `ideas.routes.test.ts`:
  - All `/api/ideas/*` routes return `401` when unauthenticated.
  - **Review Focus #1 (Secret Gift isolation):** Thiago creates a secret gift (`isSecret: true`); Thiago sees it in `GET /api/ideas?category=gift&secretOnly=true`; Nathaly does NOT see it in `GET /api/ideas` (with or without `secretOnly=true`), gets `404` on `PATCH /api/ideas/:secretId` and `DELETE /api/ideas/:secretId`, `POST /api/ideas/randomize` never selects any `'gift'` or secret idea, and when Nathaly calls `POST /api/ideas/generate` (`category: 'gift'`), the mock `geminiService.generateGiftSuggestions` receives ONLY non-secret wishlist titles and ZERO secret gift titles!
  - `POST /api/ideas` rejects `isSecret: true` for `category: 'date'` or `'food'` (`400`).
  - `POST /api/ideas/randomize` filters by `categories`, `budgetTier`, `onlyPending`, and avoids `excludeId` when `poolCount > 1`.
  - `POST /api/ideas/generate` for `'food'` returns `400` with clear pt-BR guidance if `couple_settings.regionCity` is empty, returns `200` with real grounded suggestions when configured, and maps `GeminiConfigError`/`GeminiUnavailableError` to `503`.

- [ ] **Step 2: Run tests to verify RED**

Run: `npm test --workspace=@nos/api -- src/services/gemini.service.test.ts src/routes/ideas.routes.test.ts`
Expected: FAIL because files do not exist.

- [ ] **Step 3: Implement `gemini.service.ts`, `ideas.service.ts`, `ideas.test-helpers.ts`, and `ideas.routes.ts`**

Use `@google/genai` `GoogleGenAI` with an injectable `generateContentFn` boundary so unit tests never make network calls. Ensure `listVisibleIdeas` enforces `or(eq(ideas.isSecret, false), eq(ideas.ownerUserId, viewerUserId))` at the SQL `WHERE` clause level, and `updateIdea`/`deleteIdea` enforce the same ownership check atomically inside SQL `WHERE`.

- [ ] **Step 4: Run tests & typecheck to verify GREEN**

Run: `npm test --workspace=@nos/api -- src/services/gemini.service.test.ts src/routes/ideas.routes.test.ts; npm run typecheck --workspace=@nos/api`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/services/gemini.service.ts apps/api/src/services/gemini.service.test.ts apps/api/src/services/ideas.service.ts apps/api/src/services/ideas.test-helpers.ts apps/api/src/routes/ideas.routes.ts apps/api/src/routes/ideas.routes.test.ts
git commit -m "feat(api): add Gemini AI service and Ideas Hub with Secret Gift Mode and Randomizer"
```

---

### Task 3: SAC do Casal API — Triage Bot, Sequential Protocols, Improvement Areas & AI Reply (`apps/api`)

**Files:**
- Create: `apps/api/src/services/sac.service.ts`
- Create: `apps/api/src/services/sac.test-helpers.ts`
- Create: `apps/api/src/routes/sac.routes.ts`
- Test: `apps/api/src/routes/sac.routes.test.ts`

**Interfaces:**
- Consumes: `GeminiService` (`runSacTriageTurn`, `generateSacReplyDrafts`), `PushService.notifyPartner`, `requireAuth`, Phase 3 SAC schemas & `canComplainantTransitionSacStatus` from `@nos/shared`.
- Produces:
  - `SacService` & `createPgSacRepository(db)` + `sacRoutes(app, { sacService, aiRateLimit? })`:
    - `POST /api/sac/triage` (rate-limited; accepts `{ turns }` -> returns `SacTriageResponseDto`; `503` if Gemini unavailable)
    - `POST /api/sac/tickets` (creates formal ticket filed by `authUser` against the other partner, atomically generates `SAC-YYYY-NNNN` under PostgreSQL transaction advisory lock `pg_advisory_xact_lock(743001)` keyed by year, inserts initial `sac_status_history` (`null -> 'ABERTA'`), notifies respondent via `pushService.notifyPartner` inside `try/catch` with `deepLink: '/app/hub/sac'`, returns `201 SacTicketDetailDto`)
    - `GET /api/sac/tickets` (query: `view?: 'mine_opened' | 'my_improvements' | 'all'`, `status?` -> returns `{ tickets: SacTicketDto[], improvementSummary: SacCategorySummary[] }` where `improvementSummary` aggregates categories on tickets where `respondentId === authUser.id`)
    - `GET /api/sac/tickets/:id` (`200 SacTicketDetailDto` | `404`)
    - `POST /api/sac/tickets/:id/messages` (validates ticket is not `RESOLVIDA`/`CANCELADA`; inserts `sac_messages`; if sender is `respondent` and status is `ABERTA` or `AINDA_PRECISA_MELHORAR`, atomically updates ticket status to `RESPONDIDA` and logs `sac_status_history`; notifies the other partner via Push inside `try/catch`; returns `201 { message, ticket }`)
    - `POST /api/sac/tickets/:id/ai-reply` (rate-limited; returns `403` if caller is NOT `ticket.respondentId`; returns `400` if ticket is `RESOLVIDA`/`CANCELADA`; calls `geminiService.generateSacReplyDrafts` -> returns `200 { drafts: string[] }`)
    - `PATCH /api/sac/tickets/:id/status` (returns `403` if caller is NOT `ticket.complainantId`; checks `canComplainantTransitionSacStatus` returning `400` on invalid transition; updates status + `updatedAt`, appends `sac_status_history` with optional `note`, notifies respondent via Push inside `try/catch`, returns `200 SacTicketDetailDto`)

- [ ] **Step 1: Write failing tests in `apps/api/src/routes/sac.routes.test.ts` (Review Focus #2)**

Pin explicitly:
- All `/api/sac/*` routes return `401` unauthenticated.
- `POST /api/sac/triage` calls `geminiService.runSacTriageTurn` and returns structured `readyToConfirm` + `draft` (and returns `503` when Gemini throws `GeminiConfigError`).
- `POST /api/sac/tickets` generates `SAC-YYYY-0001`, then `SAC-YYYY-0002` (including parallel `Promise.all` submissions producing distinct sequential protocol codes!), stores `complainant = thiago`, `respondent = nathaly`, logs initial `sac_status_history`, and sends formal push notification to Nathaly with `deepLink: '/app/hub/sac'` (push failure does NOT fail ticket creation!).
- **Review Focus #2 (Role enforcement):** Nathaly (respondent) calling `PATCH /api/sac/tickets/:id/status` gets `403`; Thiago (complainant) calling `POST /api/sac/tickets/:id/ai-reply` gets `403`.
- Nathaly invokes `POST /api/sac/tickets/:id/ai-reply` (`tone: 'formal_meme'`) -> receives drafts; posts reply via `POST /api/sac/tickets/:id/messages` (`aiAssisted: true`) -> status automatically becomes `RESPONDIDA`, `sac_status_history` gains `ABERTA -> RESPONDIDA`, and Thiago receives Push.
- Thiago transitions `RESPONDIDA -> AINDA_PRECISA_MELHORAR` (with note) -> Nathaly replies again (`AINDA_PRECISA_MELHORAR -> RESPONDIDA`) -> Thiago transitions `RESPONDIDA -> RESOLVIDA`; subsequent status edits or messages on `RESOLVIDA` return `400`.
- `GET /api/sac/tickets?view=my_improvements` returns Nathaly's received tickets + accurate `improvementSummary` category counts.

- [ ] **Step 2: Run tests to verify RED**

Run: `npm test --workspace=@nos/api -- src/routes/sac.routes.test.ts`
Expected: FAIL because files do not exist.

- [ ] **Step 3: Implement `sac.service.ts`, `sac.test-helpers.ts`, and `sac.routes.ts`**

Use `pg_advisory_xact_lock(743001)` inside the ticket creation transaction when computing the next yearly sequence number (`MAX` / `COUNT` for `SAC-${year}-%`) so concurrent inserts never violate `sac_tickets_protocol_code_unique`.

- [ ] **Step 4: Run tests & typecheck to verify GREEN**

Run: `npm test --workspace=@nos/api -- src/routes/sac.routes.test.ts; npm run typecheck --workspace=@nos/api`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/services/sac.service.ts apps/api/src/services/sac.test-helpers.ts apps/api/src/routes/sac.routes.ts apps/api/src/routes/sac.routes.test.ts
git commit -m "feat(api): add SAC do Casal triage bot, sequential protocols, improvement areas, and AI reply"
```

---

### Task 4: Couple Calendar & Google Calendar OAuth2 / `freeBusy` / Dual-Sync API (`apps/api`)

**Files:**
- Create: `apps/api/src/services/google-calendar.client.ts`
- Create: `apps/api/src/services/calendar.service.ts`
- Create: `apps/api/src/services/calendar.test-helpers.ts`
- Create: `apps/api/src/routes/calendar.routes.ts`
- Test: `apps/api/src/routes/calendar.routes.test.ts`

**Interfaces:**
- Consumes: `google-auth-library`, `@googleapis/calendar`, `encryptSecret` / `decryptSecret` (`apps/api/src/lib/crypto.ts`), `AppEnv` (`SESSION_SECRET`, `ENCRYPTION_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`), `PushService.notifyPartner`, `IdeasService.findAccessibleIdeaById` (optional), `requireAuth`, `computeFreeIntervals` / `classifyCalendarDay` / Phase 3 calendar schemas from `@nos/shared`.
- Produces:
  - `GoogleCalendarClient` (`createGoogleCalendarClient(env)` — injectable interface for tests):
    - `isConfigured(): boolean`
    - `createSignedOAuthState(userId: string, nowMs?: number): string` & `verifySignedOAuthState(state: string, expectedUserId: string, nowMs?: number): boolean` (HMAC-SHA256 with `SESSION_SECRET`, 10-min TTL, constant-time compare!)
    - `buildAuthUrl(state: string): string` (scopes: `calendar.calendarlist.readonly`, `calendar.freebusy`, `calendar.events`, `userinfo.email`, `access_type: 'offline'`, `prompt: 'consent'`)
    - `exchangeCode(code: string): Promise<{ refreshToken: string; email: string }>`
    - `listCalendars(refreshToken: string): Promise<GoogleCalendarListItem[]>`
    - `queryFreeBusy(refreshToken: string, input: { timeMin: string; timeMax: string; calendarIds: string[] }): Promise<{ start: string; end: string }[]>`
    - `createEvent(refreshToken: string, calendarId: string, event: GoogleEventPayload): Promise<string>`
    - `updateEvent(refreshToken: string, calendarId: string, googleEventId: string, event: GoogleEventPayload): Promise<void>`
    - `deleteEvent(refreshToken: string, calendarId: string, googleEventId: string): Promise<void>`
  - `CalendarService` & `createPgCalendarRepository(db)` + `calendarRoutes(app, { calendarService })`:
    - `GET /api/calendar/google/auth-url` (`200 { url }` | `503` if Google OAuth env unconfigured)
    - `GET /api/calendar/google/callback` (verifies `requireAuth` + signed `state` matching `authUser.id`; exchanges code, encrypts refresh token with `encryptSecret(..., env.ENCRYPTION_KEY)`, upserts `google_integrations`, redirects `302` to `/app/hub/agenda?google=connected` or `?google=error`; tampered/expired/wrong-user `state` returns `400`/`403` cleanly without storing anything!)
    - `DELETE /api/calendar/google` (disconnects current user's Google integration & clears their `freeBusy` cache)
    - `GET /api/calendar/google/status` (`200 GoogleCalendarStatusDto`: `configured`, `partners` connection flags/emails, current user's `calendars` list + selected `targetCalendarId`/`freebusyCalendarIds`, couple free windows)
    - `PATCH /api/calendar/google/preferences` (updates current user's `targetCalendarId` and `freebusyCalendarIds`, invalidates cache)
    - `PATCH /api/calendar/windows` (updates `couple_settings` `weekdayFreeStart`/`End`, `weekendFreeStart`/`End`)
    - `GET /api/calendar/month?month=YYYY-MM&tz=America/Sao_Paulo&refresh=0|1` (`200 CalendarMonthResponseDto`: 5-min in-memory `freeBusy` cache keyed by `(userId, month, tz, calendarIds)` bypassed on `refresh=1`; combines anonymized `freeBusy` + `manual_busy_days` + `couple_events` -> day summaries with `kind`, `freeWindows`, `events`, `manualBusyBy`, plus `googleWarnings`)
    - `PUT /api/calendar/manual-busy/:date` & `DELETE /api/calendar/manual-busy/:date`
    - `POST /api/calendar/events` (`201 { event, syncWarnings }`), `PATCH /api/calendar/events/:id` (`200 { event, syncWarnings }`), `DELETE /api/calendar/events/:id` (`200 { ok: true, syncWarnings }`) — validates `linkedIdeaId` is accessible (rejects partner's secret gift!), saves locally, best-effort syncs to both connected Google accounts storing `googleEventIdThiago`/`googleEventIdNathaly`, and notifies partner via Push (`deepLink: '/app/hub/agenda'`)!
    - Exposes `getNextUpcomingEvent(now?: Date)` for `WidgetService` in Task 5!

- [ ] **Step 1: Write failing tests in `apps/api/src/routes/calendar.routes.test.ts` (Review Focus #1 & #3)**

Pin explicitly:
- All `/api/calendar/*` routes return `401` unauthenticated.
- **Review Focus #3 (OAuth CSRF `state` & AES-256-GCM encryption):** `GET /api/calendar/google/auth-url` emits a signed `state`; callback with tampered, expired, or other-user `state` returns `400`/`403`; valid callback encrypts refresh token with `gcm$...` (verifying stored record !== plaintext and decrypts via `decryptSecret`) and redirects to `/app/hub/agenda?google=connected`.
- `GET /api/calendar/month?month=2026-12` works gracefully with 0 Google accounts connected (using `manual_busy_days` + `couple_events`), AND with both Google accounts connected classifies `'free_all_day'`, `'free_couple_window'`, `'couple_event'`, and `'busy'` accurately without returning any personal Google event titles; verifies 5-min `freeBusy` cache avoids duplicate calls unless `refresh=1` is passed!
- **Review Focus #3 (Dual sync & fault tolerance):** `POST /api/calendar/events` creates the local event, writes to both Thiago's and Nathaly's connected Google target calendars storing `googleEventIdThiago` & `googleEventIdNathaly`, and notifies the partner; if Nathaly's Google API throws an error, the event STILL persists (`201`), Thiago's Google event ID is saved, and `syncWarnings` reports Nathaly's sync issue cleanly. `PATCH` updates both and `DELETE` deletes both.
- **Review Focus #1:** `POST /api/calendar/events` with `linkedIdeaId` pointing to the partner's secret gift returns `400`/`404` and does not create the event.

- [ ] **Step 2: Run tests to verify RED**

Run: `npm test --workspace=@nos/api -- src/routes/calendar.routes.test.ts`
Expected: FAIL because files do not exist.

- [ ] **Step 3: Implement `google-calendar.client.ts`, `calendar.service.ts`, `calendar.test-helpers.ts`, and `calendar.routes.ts`**

Validate IANA timezone `tz` safely (falling back to `'America/Sao_Paulo'` on unknown/empty string, using `Intl.DateTimeFormat` to convert UTC instants cleanly into local calendar dates/minutes so Brazilian `America/Sao_Paulo` windows `18:00–23:00` match real wall-clock times!).

- [ ] **Step 4: Run tests & typecheck to verify GREEN**

Run: `npm test --workspace=@nos/api -- src/routes/calendar.routes.test.ts; npm run typecheck --workspace=@nos/api`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/services/google-calendar.client.ts apps/api/src/services/calendar.service.ts apps/api/src/services/calendar.test-helpers.ts apps/api/src/routes/calendar.routes.ts apps/api/src/routes/calendar.routes.test.ts
git commit -m "feat(api): add Couple Calendar with Google OAuth2 freeBusy, dual-sync, and graceful local fallback"
```

---

### Task 5: Couple Goals API, Widget Readiness API (`/api/widget/summary`) & Full Phase 3 Backend Wiring (`apps/api`)

**Files:**
- Create: `apps/api/src/services/goals.service.ts`
- Create: `apps/api/src/services/goals.test-helpers.ts`
- Create: `apps/api/src/routes/goals.routes.ts`
- Test: `apps/api/src/routes/goals.routes.test.ts`
- Create: `apps/api/src/services/widget.service.ts`
- Create: `apps/api/src/services/widget.test-helpers.ts`
- Create: `apps/api/src/routes/widget.routes.ts`
- Test: `apps/api/src/routes/widget.routes.test.ts`
- Modify: `apps/api/src/app.ts` (register `ideasRoutes`, `sacRoutes`, `calendarRoutes`, `goalsRoutes`, `widgetRoutes`)
- Modify: `apps/api/src/server.ts` (instantiate & wire all Phase 3 PG repos & services)

**Interfaces:**
- Consumes: `TimelineService.createTimelineItem`, `ShowcaseService.getCoupleSettings` & `listCounters`, `ChatService` (latest message preview), `CalendarService.getNextUpcomingEvent`, `hashToken` / `generateSessionToken` (`apps/api/src/lib/crypto.ts`), `requireAuth`, `resolveAuth`, Phase 3 goal & widget schemas from `@nos/shared`.
- Produces:
  - `GoalsService` & `createPgGoalsRepository(db)` + `goalsRoutes(app, { goalsService })`:
    - `GET /api/goals` (query: `status?`, `category?` -> `{ goals: GoalDto[] }` with nested sorted `steps` and computed `progress`)
    - `POST /api/goals` (`201 GoalDto`, supports optional initial `steps: string[]`)
    - `PATCH /api/goals/:id` (`200 GoalDto` | `404`; sets/clears `completedAt` when status enters/leaves `'CONCLUIDA'`)
    - `DELETE /api/goals/:id` (`200 { ok: true }` | `404`)
    - `POST /api/goals/:id/steps` (`201 GoalDto`), `PATCH /api/goals/:id/steps/:stepId` (`200 GoalDto`), `DELETE /api/goals/:id/steps/:stepId` (`200 GoalDto`)
    - `POST /api/goals/:id/promote-timeline` (requires `goal.status === 'CONCLUIDA'` else `400`; rejects if `promotedTimelineItemId !== null` with `409`; creates timeline item via `timelineService.createTimelineItem` with today's/completed date & optional `isPublic`, links `promotedTimelineItemId` atomically, returns `201 { goal, timelineItem }`)
  - `WidgetService` & `createPgWidgetRepository(db)` + `widgetRoutes(app, { widgetService })`:
    - `GET /api/widget/tokens` (`requireAuth` -> lists current user's non-revoked tokens without hashes/raw values)
    - `POST /api/widget/tokens` (`requireAuth` -> generates `nosw_<random>` token, stores `hashToken(raw)`, returns `201 { token: WidgetTokenDto, rawToken: string }` ONCE)
    - `DELETE /api/widget/tokens/:id` (`requireAuth` -> revokes token owned by current user -> `200 { ok: true }` | `404`)
    - `GET /api/widget/summary` (accepts `Authorization: Bearer <widgetToken>` verified against SHA-256 `tokenHash` where `revokedAt IS NULL`, OR authenticated session cookie via `resolveAuth`; returns `401` otherwise; updates `lastUsedAt` best-effort; returns `200 WidgetSummaryDto` with `coupleSubtitle`, top 4 counters, latest chat message preview, next upcoming couple event, and `generatedAt` — zero secret gifts, zero GPS coords, zero SAC transcripts!).

- [ ] **Step 1: Write failing tests in `goals.routes.test.ts` and `widget.routes.test.ts` (Review Focus #1 & #5)**

Pin explicitly:
- `goals.routes.test.ts`:
  - All `/api/goals/*` routes return `401` unauthenticated.
  - Creates goal with steps, toggles steps verifying progress updates (`0 -> 50 -> 100`), updates manual progress on stepless goal, marks goal `CONCLUIDA` (`completedAt` populated), deletes step and goal.
  - **Review Focus #5:** `POST /api/goals/:id/promote-timeline` returns `400` on `EM_ANDAMENTO` goal, returns `201` with created `timelineItem` on `CONCLUIDA` goal, and returns `409` on duplicate promotion attempt!
- `widget.routes.test.ts`:
  - `GET /api/widget/summary` returns `401` with no cookie and no Bearer token, and `401` with wrong token.
  - Creating a widget token returns `rawToken` once; listing tokens never returns `rawToken` or `tokenHash`; calling `GET /api/widget/summary` with `Authorization: Bearer <rawToken>` returns `200` with counters, latest chat preview, and next upcoming couple event (and zero secret gift / location fields!).
  - **Review Focus #5:** Revoking the token via `DELETE /api/widget/tokens/:id` immediately causes `GET /api/widget/summary` with that Bearer token to return `401`; another user trying to revoke Thiago's token gets `404`.

- [ ] **Step 2: Run tests to verify RED**

Run: `npm test --workspace=@nos/api -- src/routes/goals.routes.test.ts src/routes/widget.routes.test.ts`
Expected: FAIL because files do not exist.

- [ ] **Step 3: Implement `goals.service.ts`, `goals.test-helpers.ts`, `goals.routes.ts`, `widget.service.ts`, `widget.test-helpers.ts`, `widget.routes.ts`, and wire all Phase 3 services into `app.ts` and `server.ts`**

Add a lightweight `getLatestMessagePreview()` method on `ChatService` (or `ChatRepository`) if needed so `WidgetService` fetches the single newest chat message cleanly without pulling 30 messages.

- [ ] **Step 4: Run full API test suite & typecheck to verify GREEN**

Run: `npm test --workspace=@nos/api; npm run typecheck --workspace=@nos/api`
Expected: All API tests pass, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src
git commit -m "feat(api): add Couple Goals, revocable Widget Summary API, and wire all Phase 3 services"
```

---

### Task 6: Frontend — Tabbed `Nós` (`/app/nos`): Timeline, Ideas Hub (Secret Mode + Randomizer + Gemini) & Couple Goals (`apps/web`)

**Files:**
- Create: `apps/web/src/components/TimelineSection.tsx` (extracted from `NosPage.tsx`)
- Create: `apps/web/src/components/IdeasSection.tsx`
- Test: `apps/web/src/components/IdeasSection.test.tsx`
- Create: `apps/web/src/components/GoalsSection.tsx`
- Test: `apps/web/src/components/GoalsSection.test.tsx`
- Modify: `apps/web/src/pages/NosPage.tsx` & `apps/web/src/pages/NosPage.test.tsx`

**Interfaces:**
- Consumes: `useAuth()`, `apiFetch`, `useSearchParams` (`?tab=timeline|ideias|metas`, `?sub=dates|lugares|presentes|secreto`), `IdeaDto`, `GeminiIdeaSuggestionDto`, `GoalDto`, `/api/ideas/*`, `/api/goals/*`, `/api/timeline/*`.
- Produces:
  - Tabbed `<NosPage />` with accessible WAI-ARIA tabs (**Linha do Tempo**, **Ideias**, **Metas**) synced to `?tab=` query param, preserving all existing Timeline functionality in `<TimelineSection />`.
  - `<IdeasSection />`:
    - Category tabs: **Dates**, **Lugares para comer**, **Presentes** (with sub-filters *Desejos da Nathaly*, *Desejos do Thiago*, and **Modo Secreto** clearly marked with `Lock` icon and `"Só você vê"` badge).
    - Full create/edit/delete (inline confirmation, zero `window.confirm`), status toggle (`Quero fazer` / `Já fizemos`), budget (`$`/`$$`/`$$$`), tags, optional link (safe `rel="noopener noreferrer"`), and `"Agendar"` link navigating to `/app/hub/agenda?ideaId=<id>&ideaTitle=<title>`.
    - **Sorteador ("O que vamos fazer hoje?"):** panel/modal with category filter (Dates / Lugares / Ambos), budget filter, pending-only toggle, visual shuffle/reveal animation (`motion-reduce:transition-none`), "Sortear de novo", and "Marcar na Agenda".
    - **Gerador Gemini:** context-aware generator for **Lugares reais na região** (displays verified Search Grounding sources + 1-tap `"Salvar na lista"`), **Dates conceituais** (1-tap save), and **Presentes** (target partner selector + 1-tap `"Salvar no Modo Secreto"`!), showing neutral high-contrast `role="alert"` on `503`/`400` without losing inputs.
  - `<GoalsSection />`:
    - Shared goals list with category/status filter, progress bar (`tabular-nums`), checklist step add/toggle/delete, manual progress slider for stepless goals, inline delete confirmation, and **"Registrar na Linha do Tempo"** button on completed goals (`POST /api/goals/:id/promote-timeline`).

- [ ] **Step 1: Write failing tests in `IdeasSection.test.tsx`, `GoalsSection.test.tsx`, and extend `NosPage.test.tsx` (Review Focus #4 & #5)**

Pin explicitly:
- `NosPage.test.tsx`: keeps all 5 existing Timeline tests passing + verifies WAI-ARIA tab switching between **Linha do Tempo**, **Ideias**, and **Metas** (including `?tab=ideias` and `?tab=metas` deep links).
- `IdeasSection.test.tsx`:
  - Loads ideas, creates a Date and a Secret Gift (`isSecret: true`, `category: 'gift'`), deletes with inline confirm, runs Sorteador (`POST /api/ideas/randomize`) displaying the drawn item and "Marcar na Agenda" link.
  - Runs Gemini Food generator (`POST /api/ideas/generate`), displays grounded source link, saves a suggestion with 1 tap (`source: 'gemini'`); runs Gemini Gift generator and saves directly into Secret Mode (`isSecret: true`).
  - Suppresses empty state on initial fetch error with retry; shows neutral `role="alert"` on Gemini `503` without clearing filters.
- `GoalsSection.test.tsx`:
  - Loads goals, creates a goal with steps, toggles a step (`PATCH /api/goals/:id/steps/:stepId`), updates progress display, promotes a completed goal via `POST /api/goals/:id/promote-timeline` showing `"Registrada na Linha do Tempo"`, and suppresses empty state on initial fetch error with retry.

- [ ] **Step 2: Run web tests to verify RED**

Run: `npm test --workspace=@nos/web -- src/pages/NosPage.test.tsx src/components/IdeasSection.test.tsx src/components/GoalsSection.test.tsx`
Expected: FAIL because new components do not exist.

- [ ] **Step 3: Implement `TimelineSection.tsx`, `IdeasSection.tsx`, `GoalsSection.tsx`, and refactor `NosPage.tsx`**

Follow `DESIGN.md` tokens strictly (`44×44px` tap targets, `16px` inputs, `>= 11px` text floor, neutral `role="alert"` errors, `lucide-react` icons only, zero emojis as UI icons).

- [ ] **Step 4: Run web tests & typecheck to verify GREEN**

Run: `npm test --workspace=@nos/web -- src/pages/NosPage.test.tsx src/components/IdeasSection.test.tsx src/components/GoalsSection.test.tsx; npm run typecheck --workspace=@nos/web`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/TimelineSection.tsx apps/web/src/components/IdeasSection.tsx apps/web/src/components/IdeasSection.test.tsx apps/web/src/components/GoalsSection.tsx apps/web/src/components/GoalsSection.test.tsx apps/web/src/pages/NosPage.tsx apps/web/src/pages/NosPage.test.tsx
git commit -m "feat(web): build tabbed Nos hub with Ideas, Secret Mode, Randomizer, Gemini generator, and Goals"
```

---

### Task 7: Frontend — SAC do Casal (`/app/hub/sac`): Triage Bot, Protocols, Improvement Areas & AI Reply (`apps/web`)

**Files:**
- Create: `apps/web/src/pages/SacPage.tsx`
- Test: `apps/web/src/pages/SacPage.test.tsx`
- Modify: `apps/web/src/App.tsx` (add `/app/hub/sac` route)

**Interfaces:**
- Consumes: `useAuth()`, `apiFetch`, `SacTicketDto`, `SacTicketDetailDto`, `SacTriageResponseDto`, `SacCategorySummary`, `SacReplyTone`, `/api/sac/*`.
- Produces:
  - `<SacPage />` at `/app/hub/sac`:
    - 3 WAI-ARIA tabs: **Abrir Reclamação** (formal meme-style corporate ombudsman triage chat with Gemini), **Meus Protocolos** (tickets I opened), and **Pontos de Melhoria** (tickets filed against me + recurring themes summary).
    - **Triage Bot flow:** user chats with the triage bot (`POST /api/sac/triage`); when `readyToConfirm === true`, renders the **Cartão de Confirmação Formal** displaying category, date, severity, summary, details, and expected resolution (with option to keep chatting/adjusting or click **"Confirmar e Protocolar"** -> `POST /api/sac/tickets`, switching to the new protocol card with `SAC-YYYY-NNNN` in `tabular-nums`). Handles Gemini `503` cleanly with a neutral alert and fallback option to fill the formal form manually so the SAC never becomes unusable if Gemini is offline!
    - **Protocol Detail & Lifecycle:** shows full message thread and status timeline; **Complainant** sees status action buttons (`Resolvida`, `Ainda precisa melhorar`, `Cancelar` with inline confirmation on cancel) while **Respondent** sees reply box + **"Resposta assistida por IA"** tone selector (*Formal pelo meme*, *Carinhosa e sincera*, *Pedido de desculpas + plano prático* -> `POST /api/sac/tickets/:id/ai-reply`) where clicking a generated draft populates the editable reply box before sending (`aiAssisted: true`).

- [ ] **Step 1: Write failing tests in `apps/web/src/pages/SacPage.test.tsx` (Review Focus #4 & #5)**

Pin explicitly:
- Runs a triage turn (`POST /api/sac/triage`), displays the **Cartão de Confirmação Formal** when `readyToConfirm: true`, clicks `"Confirmar e Protocolar"` (`POST /api/sac/tickets`), and renders protocol `SAC-2026-0001`.
- In **Pontos de Melhoria** (ticket where current user is respondent), renders recurring category summary, requests AI-assisted reply drafts (`POST /api/sac/tickets/:id/ai-reply`), inserts draft into composer, sends reply (`POST /api/sac/tickets/:id/messages` with `aiAssisted: true`), and verifies complainant-only status buttons (`Resolvida` / `Cancelar`) are NOT rendered for respondent.
- In **Meus Protocolos** (ticket where current user is complainant), transitions status to `RESOLVIDA` (`PATCH /api/sac/tickets/:id/status`) and verifies AI-reply button is NOT rendered for complainant.
- Suppresses empty state on initial fetch error with retry; handles Gemini `503` gracefully with neutral `role="alert"` + manual formal complaint fallback.

- [ ] **Step 2: Run web test to verify RED**

Run: `npm test --workspace=@nos/web -- src/pages/SacPage.test.tsx`
Expected: FAIL because `SacPage.tsx` does not exist.

- [ ] **Step 3: Implement `apps/web/src/pages/SacPage.tsx` and wire `/app/hub/sac` in `App.tsx`**

Keep tone cleanly formal-meme in pt-BR, zero emojis as UI icons (`lucide-react` `Scale`, `FileText`, `ShieldAlert`, `Sparkles`, `CheckCircle2`, `Send`), `tabular-nums` on protocol numbers, and full `DESIGN.md` Neon Suave compliance.

- [ ] **Step 4: Run web tests & typecheck to verify GREEN**

Run: `npm test --workspace=@nos/web -- src/pages/SacPage.test.tsx; npm run typecheck --workspace=@nos/web`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/pages/SacPage.tsx apps/web/src/pages/SacPage.test.tsx apps/web/src/App.tsx
git commit -m "feat(web): build SAC do Casal with formal Gemini triage, protocols, improvement areas, and AI reply"
```

---

### Task 8: Frontend — Couple Calendar (`/app/hub/agenda`), Google OAuth UI, Live Hub Links, Widget Tokens & Docker Verification (`apps/web`)

**Files:**
- Create: `apps/web/src/components/GoogleCalendarSettingsCard.tsx`
- Create: `apps/web/src/pages/AgendaPage.tsx`
- Test: `apps/web/src/pages/AgendaPage.test.tsx`
- Modify: `apps/web/src/pages/PrivateShellPages.tsx` (`HubPage`: replace all 5 `"Em breve"` rows with real live navigation links + add compact Widget API Tokens management card)
- Modify: `apps/web/src/App.tsx` (wire `/app/hub/agenda` -> `<AgendaPage />`)
- Modify: `apps/web/src/App.test.tsx` (verify `/app/hub` live links & Phase 3 routes)

**Interfaces:**
- Consumes: `useAuth()`, `apiFetch`, `useSearchParams` (`?ideaId=...&ideaTitle=...`, `?google=connected|error`), `CalendarMonthResponseDto`, `GoogleCalendarStatusDto`, `WidgetTokenDto`, `/api/calendar/*`, `/api/widget/tokens*`.
- Produces:
  - `<AgendaPage />` at `/app/hub/agenda`:
    - Month switcher (`< Mês YYYY >` + `"Atualizar disponibilidade"` triggering `refresh=1`), monthly grid with accessible day cells (`min-h-[44px]`, `tabular-nums`) and color-coded legend (**Dia inteiro livre** emerald strong, **Livre na janela** emerald soft, **Evento do casal** pink, **Ocupado** neutral/blue).
    - Selected-day detail panel: common free time windows (`18:00–23:00`), couple events with edit/delete (inline confirmation), non-fatal Google sync badges/warnings, and local `"Marcar dia como ocupado"` / `"Remover bloqueio manual"` button for days without Google sync.
    - Event composer prefilled automatically when navigated with `?ideaId=<id>&ideaTitle=<title>`, submitting `POST /api/calendar/events` or `PATCH /api/calendar/events/:id` and displaying any `syncWarnings` neutrally.
    - `<GoogleCalendarSettingsCard />`: shows Thiago & Nathaly Google connection badges, `"Conectar Google Agenda"` (`GET /api/calendar/google/auth-url` -> redirect) / `"Desconectar"`, multi-calendar checkboxes (`freebusyCalendarIds`), target calendar select (`targetCalendarId`), and couple window time inputs (`weekdayFreeStart`/`End`, `weekendFreeStart`/`End`). Displays confirmation/error banner when returning from `?google=connected` or `?google=error`.
  - Updated `<HubPage />`: all modules live (Agenda do Casal, SAC do Casal, Ideias & Roleta, Presentes & Modo Secreto, Metas do Casal, plus Notificações, Avatares & Molduras, Capa e Vitrine Pública) — zero `"Em breve"` placeholders left! Includes compact **API para Widgets (iOS)** section to create/copy-once/revoke read-only tokens for `GET /api/widget/summary`.

- [ ] **Step 1: Write failing tests in `apps/web/src/pages/AgendaPage.test.tsx` and update `apps/web/src/App.test.tsx` (Review Focus #5)**

Pin explicitly:
- `AgendaPage.test.tsx`:
  - Loads `/api/calendar/month` and `/api/calendar/google/status`, renders color-coded free/event/busy days, selects a day to view common free windows (`18:00–23:00`) and couple events.
  - Prefills event title from `?ideaId=...&ideaTitle=Jantar+Italiano`, creates event via `POST /api/calendar/events`, displays non-fatal `syncWarnings`, and deletes an event with inline confirmation.
  - Toggles manual busy day (`PUT`/`DELETE /api/calendar/manual-busy/:date`), saves couple window times (`PATCH /api/calendar/windows`), and shows `?google=connected` status banner.
  - Suppresses empty states on initial fetch error with retry.
- `App.test.tsx`:
  - Verifies `HubPage` renders live links for Agenda, SAC, Ideias, Presentes, and Metas (zero `"Em breve"` text), and can create/revoke a Widget API token.

- [ ] **Step 2: Run web tests to verify RED**

Run: `npm test --workspace=@nos/web -- src/pages/AgendaPage.test.tsx src/App.test.tsx`
Expected: FAIL because `AgendaPage.tsx` does not exist and `HubPage` still renders `"Em breve"`.

- [ ] **Step 3: Implement `GoogleCalendarSettingsCard.tsx`, `AgendaPage.tsx`, update `PrivateShellPages.tsx` & `App.tsx`**

Follow `DESIGN.md` tokens strictly; avoid `window.confirm`; use neutral high-contrast `role="alert"` banners; keep files modular and readable.

- [ ] **Step 4: Run full workspace verification & Docker production smoke check**

Run:
1. `npm test` (all 3 workspaces)
2. `npm run typecheck` (all 3 workspaces + `tsconfig.sw.json`)
3. `npm run build` (all 3 workspaces + check `apps/web/dist/sw.js` has `0` duplicate precache entries)
4. `docker build -t nos-app:phase3-test .`
5. `docker run --rm nos-app:phase3-test node -e "Promise.all([import('@google/genai'), import('@googleapis/calendar'), import('google-auth-library')]).then(() => console.log('PHASE3_DEPS_OK'))"`

Expected: All tests pass, 0 TS errors, clean production build + PWA SW, Docker image builds cleanly and prints `PHASE3_DEPS_OK`.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): build Couple Calendar with Google OAuth, live Hub links, and Widget token manager"
```
