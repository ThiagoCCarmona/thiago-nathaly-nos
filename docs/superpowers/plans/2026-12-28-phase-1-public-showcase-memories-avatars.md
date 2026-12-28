# Nós (`nos.tccodes.com.br`) — Phase 1: Public Showcase, Feed, Timeline, Counters & Avatar Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the complete public romantic showcase (`/`), secure `sharp` media pipeline with EXIF/GPS stripping and strict scope isolation, configurable romantic counters, public/private couple feed with anonymous cookie-deduplicated likes, chronological couple timeline, and private Avatar & Customizable Frame Studio.

**Architecture:** Extends the merged Phase 0 TypeScript monorepo (`@nos/shared`, `@nos/api`, `@nos/web`) with Drizzle migration `0001_phase1_memories.sql`, Fastify multipart image ingestion (`@fastify/multipart` + `sharp` writing sanitized files under `UPLOAD_DIR` served exclusively through scope-checked `GET /api/media/:id`), repository-backed services (`media`, `showcase`, `posts`, `timeline`, `avatar`) testable both in-memory and against Postgres, and Neon Suave OLED React views wired into `/` and `/app/*`.

**Tech Stack:** TypeScript 5.8, Zod 3, Fastify 5, `@fastify/multipart`, `sharp`, Drizzle ORM + PostgreSQL, React 19, Tailwind CSS v4, `lucide-react`, Vitest 3, Testing Library, Docker (`node:22-slim`).

**Spec:** [docs/superpowers/specs/2026-12-28-nos-couple-app-design.md](../specs/2026-12-28-nos-couple-app-design.md)

---

## Global Constraints

- **Domain:** `nos.tccodes.com.br` (no `+` in hostname).
- **Privacy Tiers (Non-Negotiable):**
  - Public `/` displays ONLY: dedicated `public_cover` image (if uploaded) or `T + N` initials, `public_subtitle`, `counters` with `is_public = true`, `posts` with `is_public = true` (author `displayName` only — NEVER private avatars), and `timeline_items` with `is_public = true`.
  - Avatars (`private_avatar`) and custom PNG frame overlays (`private_frame`) are **strictly private behind authentication** (`401` when unauthenticated).
  - Flipping a post or timeline item from `is_public = true` to `is_public = false` must immediately revoke unauthenticated access to its linked `media_files` via `GET /api/media/:id`.
- **Media Safety:** Strip all EXIF/GPS metadata automatically via `sharp` (after `.rotate()` auto-orientation); accept only JPEG/PNG/WebP up to 10 MB; reject SVG/HTML/non-image payloads; never expose `UPLOAD_DIR` statically; always send `X-Content-Type-Options: nosniff`.
- **Partner Parity:** Either partner (`thiago` or `nathaly`) can toggle `is_public` on any post/timeline item/counter, edit `couple_settings`, and upload/change the avatar photo or active frame for **either themselves OR the other partner**.
- **Visual Direction (`Neon Suave` OLED iOS-Native):** Strict compliance with `DESIGN.md` — `#050507` canvas, `#101015` surface, `#181822` elevated, `#FF4D94` primary pink with `#050507` dark ink on solid neon fills, `#FF85B8` / `#7DD3FC` / `#6EE7B7` accessible colored text on dark surfaces, neutral high-contrast error alerts (never pink for errors), `Space Grotesk` + `Inter` (`tabular-nums`), min 44×44px tap targets, `16px` input floor, `env(safe-area-inset-*)`, zero emojis as UI icons (`lucide-react` only).
- **Docker Production Parity:** Adding `sharp` to `apps/api` runtime `dependencies` must build cleanly in the Linux `node:22-slim` multi-stage `Dockerfile`.

## Review Focus

1. **Private media isolation & immediate revocation on visibility flip:** Unauthenticated `GET /api/media/:id` for `private_avatar`, `private_frame`, or media linked only to a private post/timeline item must return `401`/`403`; toggling a post from `is_public = true` to `false` must immediately make its previously accessible `GET /api/media/:id` return `401` for unauthenticated callers. *(Pinned in Task 2 & Task 3)*
2. **EXIF/GPS stripping & malicious upload rejection:** Uploading a JPEG containing embedded EXIF GPS bytes must store a WebP whose metadata has zero EXIF/GPS tags; uploading an SVG (`image/svg+xml`), bogus bytes disguised as `image/jpeg`, or >10 MB payload must fail cleanly with `400`/`413`. *(Pinned in Task 2)*
3. **Anonymous public like deduplication & private post non-disclosure:** Unauthenticated `POST /api/posts/:id/like` on a public post sets an `HttpOnly` `nos_visitor` cookie and toggles `0 -> 1 -> 0` (never incrementing twice for the same browser); calling it unauthenticated on a private post ID must return `404` without disclosing existence. *(Pinned in Task 3)*
4. **Partner cross-editing of avatars & safe custom frame deletion:** `thiago` can update `nathaly`'s avatar and frame (and vice versa); attempting to delete a built-in preset frame returns `400`; deleting a custom frame currently worn by a user resets that user's `activeFrameId` cleanly to `null` (falling back to default preset) instead of throwing an FK error. *(Pinned in Task 5)*
5. **Public showcase privacy & mobile layout resilience:** `GET /api/public/showcase` never includes `avatarMediaId`, `avatarUrl`, `activeFrame`, or `is_public = false` records; `PublicHomePage` renders 0 private avatar images, supports 4-digit counters on 390px viewports without clipping, and serves dynamic OpenGraph tags on both `/` and `/index.html`. *(Pinned in Task 4 & Task 6)*

---

## File Structure Map

```text
packages/shared/src/
├── index.ts                                   # Re-export Phase 1 contracts
├── memories.ts                                # Counters, settings, posts, timeline, avatar frames Zod schemas + computeCounterValue
└── memories.test.ts

apps/api/
├── drizzle/
│   └── 0001_phase1_memories.sql               # New tables: avatar_frames, counters, posts, post_media, post_likes, timeline_items, timeline_media
├── src/
│   ├── db/schema.ts                           # Extend with Phase 1 tables & relations
│   ├── cli/seed.ts                            # Also seed 6 built-in Neon Suave preset avatar frames idempotently
│   ├── services/
│   │   ├── media.service.ts                   # sharp EXIF-strip/WebP/PNG pipeline + scope-based access control
│   │   ├── media.service.test.ts
│   │   ├── showcase.service.ts                # Couple settings, counters CRUD/reset, public showcase aggregation
│   │   ├── showcase.service.test.ts
│   │   ├── posts.service.ts                   # Posts CRUD, visibility toggle, visitor/user toggleable likes
│   │   ├── posts.service.test.ts
│   │   ├── timeline.service.ts                # Timeline CRUD & chronological ordering
│   │   ├── timeline.service.test.ts
│   │   ├── avatar.service.ts                  # Partner avatar profiles, preset/custom frames CRUD
│   │   └── avatar.service.test.ts
│   ├── routes/
│   │   ├── media.routes.ts                    # POST /api/media/upload, GET /api/media/:id
│   │   ├── media.routes.test.ts
│   │   ├── showcase.routes.ts                 # GET /api/public/showcase, /api/settings, /api/counters/*
│   │   ├── showcase.routes.test.ts
│   │   ├── posts.routes.ts                    # /api/posts/* + rate-limited public POST /api/posts/:id/like
│   │   ├── posts.routes.test.ts
│   │   ├── timeline.routes.ts                 # /api/timeline/*
│   │   ├── timeline.routes.test.ts
│   │   ├── avatar.routes.ts                   # /api/avatars/profiles/*, /api/avatars/frames/*
│   │   ├── avatar.routes.test.ts
│   │   └── spa.routes.ts                      # Dynamic OG tags (title, subtitle, public cover) on / and /index.html
│   ├── app.ts                                 # Register @fastify/multipart + Phase 1 routes
│   └── server.ts                              # Wire PG repositories for Phase 1 services

apps/web/src/
├── lib/
│   ├── api.ts                                 # Add apiUploadFile helper for FormData multipart uploads
│   └── media.ts                               # Client-side 1:1 circular canvas crop helper
├── components/
│   ├── FramedAvatar.tsx                       # Renders private photo + preset/custom CSS/SVG or PNG frame overlay
│   ├── FramedAvatar.test.tsx
│   ├── PhotoLightbox.tsx                      # Full-screen dark photo viewer with keyboard Esc & close button
│   ├── CounterStrip.tsx                       # Reusable responsive counter grid (390px 4-digit safe)
│   └── PostCard.tsx                           # Shared post card (public initials mode vs private FramedAvatar mode)
├── pages/
│   ├── PublicHomePage.tsx                     # Live public cover, counters, public posts with likes, public timeline
│   ├── PublicHomePage.test.tsx
│   ├── HomePage.tsx                           # Private Início: counters manager + 1-tap reset + unified feed + post composer
│   ├── HomePage.test.tsx
│   ├── NosPage.tsx                            # Chronological Timeline grouped by year/month + create/edit/delete
│   ├── NosPage.test.tsx
│   ├── AvatarStudioPage.tsx                   # Partner switcher (Thiago/Nathaly), 1:1 photo crop upload, preset & custom frame creator
│   ├── AvatarStudioPage.test.tsx
│   ├── ShowcaseSettingsPage.tsx               # Dedicated public cover photo upload, subtitle & regionCity editor
│   ├── PrivateShellPages.tsx                  # Update HubPage links to AvatarStudioPage & ShowcaseSettingsPage; keep Chat/Mapa shells
│   └── App.tsx                                # Wire nested /app/hub/avatares & /app/hub/vitrine + updated Home/Nos pages
```

---

### Task 1: Shared Phase 1 Contracts (`@nos/shared`) & Drizzle Schema + Migration (`apps/api`)

**Files:**
- Create: `packages/shared/src/memories.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/src/memories.test.ts`
- Modify: `apps/api/src/db/schema.ts`
- Create: `apps/api/drizzle/0001_phase1_memories.sql` (generated via `drizzle-kit generate`)
- Modify: `apps/api/drizzle/meta/_journal.json` (updated by `drizzle-kit generate`)

**Interfaces:**
- Consumes: `COUPLE_USERNAMES`, `usernameSchema`, `NEON_SUAVE_TOKENS` from `@nos/shared`; existing Phase 0 tables in `apps/api/src/db/schema.ts`.
- Produces (from `@nos/shared`):
  - `counterModeSchema` (`'count_up' | 'since_reset' | 'countdown'`), `accentColorSchema` (`'pink' | 'blue' | 'green'`), `createCounterSchema`, `updateCounterSchema`, `counterDtoSchema`
  - `computeCounterDays(mode: CounterMode, referenceDateIso: string, now?: Date): number` (calendar-day UTC/date-string arithmetic: `count_up` & `since_reset` return `>= 0` elapsed days; `countdown` returns `>= 0` remaining days clamped at `0`)
  - `updateCoupleSettingsSchema`, `coupleSettingsDtoSchema`, `publicShowcaseDtoSchema`
  - `createPostSchema`, `updatePostSchema`, `postDtoSchema`, `publicPostDtoSchema`, `postLikeResponseSchema`
  - `createTimelineItemSchema`, `updateTimelineItemSchema`, `timelineItemDtoSchema`, `publicTimelineItemDtoSchema`
  - `frameBorderStyleSchema` (`'solid' | 'gradient' | 'double' | 'dashed' | 'glow'`), `frameConfigSchema`, `createAvatarFrameSchema`, `avatarFrameDtoSchema`, `updatePartnerAvatarSchema`, `partnerAvatarProfileSchema`
  - `PRESET_AVATAR_FRAMES`: readonly array of 6 built-in Neon Suave preset frame definitions (id slug, name, `FrameConfig`)
- Produces (from `apps/api/src/db/schema.ts`):
  - Drizzle tables `avatarFrames`, `counters`, `posts`, `postMedia`, `postLikes`, `timelineItems`, `timelineMedia`, plus FK references on `users.avatarMediaId` / `users.activeFrameId` (with `onDelete: 'set null'`).

- [ ] **Step 1: Write failing unit tests for Phase 1 shared schemas & `computeCounterDays`**

Create `packages/shared/src/memories.test.ts` testing:
- `computeCounterDays`: `count_up` (428 days elapsed), `since_reset` (0 days when reset today, 3 days later), `countdown` (10 days remaining, clamps to 0 once date passes).
- `frameConfigSchema`: accepts valid hex colors, border styles, thickness `2..8`, badge text `<= 6` chars; rejects invalid hex or badge text `> 6` chars.
- `PRESET_AVATAR_FRAMES`: has at least 6 unique presets all validating cleanly against `frameConfigSchema`.
- `createPostSchema`, `createTimelineItemSchema` (valid `YYYY-MM-DD` date, optional lat/lng bounds `-90..90` / `-180..180`), `updateCoupleSettingsSchema`, and `publicShowcaseDtoSchema` (explicitly has NO `avatarUrl` or `activeFrame` fields on public posts/timeline!).

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=@nos/shared`
Expected: FAIL because `memories.ts` does not exist yet.

- [ ] **Step 3: Implement `packages/shared/src/memories.ts`, export in `index.ts`, extend `apps/api/src/db/schema.ts`, and generate Drizzle migration**

Implement:
- `packages/shared/src/memories.ts` & export in `packages/shared/src/index.ts`.
- Extend `apps/api/src/db/schema.ts` with `avatarFrames`, `counters`, `posts`, `postMedia`, `postLikes`, `timelineItems`, `timelineMedia` (using `doublePrecision` for optional `lat`/`lng`, composite primary keys on `postMedia`, `postLikes`, `timelineMedia`, `onDelete: 'cascade'` on join tables, `onDelete: 'set null'` on `users.activeFrameId` and `users.avatarMediaId`).
- Run `npx --workspace=@nos/api drizzle-kit generate --name phase1_memories` to generate `apps/api/drizzle/0001_phase1_memories.sql` and update `meta/_journal.json`. Inspect the generated SQL to verify clean ordering and FKs.

- [ ] **Step 4: Run tests, build, and typecheck across workspaces**

Run: `npm run build --workspace=@nos/shared; npm test --workspace=@nos/shared; npm run typecheck --workspace=@nos/api`
Expected: PASS with 0 TS errors and clean generated SQL migration.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/api/src/db/schema.ts apps/api/drizzle
git commit -m "feat(shared,api): add Phase 1 Zod contracts, Drizzle schema, and SQL migration"
```

---

### Task 2: Secure Media Upload, `sharp` Image Processing (EXIF/GPS Strip) & Scope-Checked Serving (`apps/api`)

**Files:**
- Modify: `apps/api/package.json` (add runtime `dependencies`: `sharp`, `@fastify/multipart`)
- Create: `apps/api/src/services/media.service.ts`
- Create: `apps/api/src/services/media.test-helpers.ts`
- Create: `apps/api/src/routes/media.routes.ts`
- Modify: `apps/api/src/app.ts`
- Test: `apps/api/src/services/media.service.test.ts`
- Test: `apps/api/src/routes/media.routes.test.ts`

**Interfaces:**
- Consumes: `MediaVisibilityScope` & `mediaFiles` from `schema.ts`, `resolveAuth` & `requireAuth` from `auth.plugin.ts`, `AppEnv` (`UPLOAD_DIR`).
- Produces:
  - `MediaRepository` interface + `createPgMediaRepository(db)` + `createInMemoryMediaRepository()` (for tests):
    - `createMedia(record)`
    - `findMediaById(id)`
    - `deleteMedia(id)`
    - `isMediaPubliclyAccessible(mediaId, scope)` (checks: `public_cover` -> referenced by `couple_settings.public_cover_media_id`; `post` -> linked to a `posts` row with `is_public = true`; `timeline` -> linked to a `timeline_items` row with `is_public = true`; `private_avatar`/`private_frame`/`private_chat` -> always `false`!)
  - `MediaService`:
    - `uploadImage(input: { buffer: Buffer; declaredMime: string; scope: MediaVisibilityScope; ownerUserId: string }): Promise<MediaRecord>`
    - `resolveMediaForRead(mediaId: string, viewer: AuthUser | null): Promise<{ record: MediaRecord; absolutePath: string; isPublicCache: boolean } | { denied: 401 | 404 }>`
    - `deleteMediaFile(mediaId: string): Promise<void>`
  - Routes:
    - `POST /api/media/upload` (`requireAuth`, multipart fields: `file`, `scope`; returns `201 { id, url: '/api/media/' + id, mimeType, width, height, sizeBytes }`)
    - `GET /api/media/:id` (`resolveAuth` optional; streams file with `Content-Type`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, max-age=3600` or `public, max-age=300`; returns `401` for unauthorized private media and `404` for missing IDs).

- [ ] **Step 1: Add `sharp` and `@fastify/multipart` to `apps/api/package.json` and install**

Add `"sharp": "^0.34.1"` and `"@fastify/multipart": "^9.0.3"` to `apps/api/package.json` `dependencies` and run `npm install`.

- [ ] **Step 2: Write failing tests for MediaService & MediaRoutes (Review Focus #1 & #2)**

Create `apps/api/src/services/media.service.test.ts`:
- Generates a real synthetic JPEG buffer containing embedded EXIF GPS bytes (via `sharp(...).withExif({ IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '23/1 33/1 0/1' } }).jpeg().toBuffer()`), uploads via `uploadImage({ scope: 'post', ... })`, reads stored file back with `sharp(file).metadata()`, and asserts: format is `'webp'`, `exif` is `undefined`, width `<= 1920`, and file exists inside temp `uploadDir`.
- Uploads a transparent PNG with `scope: 'private_frame'` and verifies format stays `'png'` with `hasAlpha === true` and `exif === undefined`.
- Rejects SVG (`<svg>...</svg>` declared as `image/svg+xml` or spoofed as `image/jpeg`), random garbage bytes, and buffers `> 10 * 1024 * 1024` bytes.
- Verifies `resolveMediaForRead`: `private_avatar` & `private_frame` return `{ denied: 401 }` when `viewer === null` and succeed when `viewer` is authenticated; `post` returns `{ denied: 401 }` when unlinked/private and succeeds publicly ONLY when `isMediaPubliclyAccessible` returns `true`, immediately reverting to `{ denied: 401 }` once visibility flips to `false`!

Create `apps/api/src/routes/media.routes.test.ts`:
- `POST /api/media/upload` rejects unauthenticated calls with `401`.
- Authenticated multipart upload returns `201` with `/api/media/:id`; subsequent `GET /api/media/:id` returns `200` with `X-Content-Type-Options: nosniff` for authenticated user, and `401` for unauthenticated request on `private_avatar`.

- [ ] **Step 3: Run tests to verify they fail**

Run: `npm test --workspace=@nos/api`
Expected: FAIL because `media.service.ts` and `media.routes.ts` do not exist yet.

- [ ] **Step 4: Implement `media.service.ts`, `media.test-helpers.ts`, `media.routes.ts`, and wire into `app.ts`**

Implement:
- `apps/api/src/services/media.service.ts`:
  - Max size `10 * 1024 * 1024` bytes.
  - Strictly inspect actual image metadata via `sharp(buffer).metadata()` — allow only `'jpeg' | 'png' | 'webp'` (reject `'svg'`, `'gif'`, `'pdf'`, etc., regardless of `declaredMime`!).
  - Processing:
    - `private_frame`: `sharp(buffer).rotate().resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png({ compressionLevel: 9 })` (preserves transparency, strips EXIF).
    - `private_avatar`: `sharp(buffer).rotate().resize(512, 512, { fit: 'cover' }).webp({ quality: 84 })`.
    - `public_cover` / `post` / `timeline` / `private_chat`: `sharp(buffer).rotate().resize(1920, 1920, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 })`.
  - Write atomically under `path.join(uploadDir, `${uuid}.${ext}`)` (ensuring `mkdir(uploadDir, { recursive: true })` and verifying resolved path stays inside `uploadDir`).
- `apps/api/src/routes/media.routes.ts`: register `@fastify/multipart` (`limits: { fileSize: 10 * 1024 * 1024, files: 1 }`), expose `POST /api/media/upload` and `GET /api/media/:id`.
- Wire optional `mediaService` in `buildApp` (`apps/api/src/app.ts`) so existing Phase 0 route tests continue working untouched while full apps mount media routes!

- [ ] **Step 5: Run all API tests & typecheck**

Run: `npm test --workspace=@nos/api; npm run typecheck --workspace=@nos/api`
Expected: All tests PASS with 0 TS errors.

- [ ] **Step 6: Commit**

```bash
git add apps/api package-lock.json
git commit -m "feat(api): add sharp EXIF-stripping media upload and scope-checked serving"
```

---

### Task 3: Feed (Public/Private Posts + Anonymous Cookie Likes) & Couple Timeline API (`apps/api`)

**Files:**
- Create: `apps/api/src/services/posts.service.ts`
- Create: `apps/api/src/services/posts.test-helpers.ts`
- Create: `apps/api/src/services/timeline.service.ts`
- Create: `apps/api/src/services/timeline.test-helpers.ts`
- Create: `apps/api/src/routes/posts.routes.ts`
- Create: `apps/api/src/routes/timeline.routes.ts`
- Modify: `apps/api/src/app.ts`
- Test: `apps/api/src/routes/posts.routes.test.ts`
- Test: `apps/api/src/routes/timeline.routes.test.ts`

**Interfaces:**
- Consumes: `@nos/shared` (`createPostSchema`, `updatePostSchema`, `createTimelineItemSchema`, `updateTimelineItemSchema`), `auth.plugin.ts` (`requireAuth`, `resolveAuth`), `MediaService` / `MediaRepository` (validates uploaded `mediaIds` exist & belong to matching scope `'post'` / `'timeline'`).
- Produces:
  - `PostsService` + `PostsRepository` (`createPgPostsRepository`, `createInMemoryPostsRepository`):
    - `listPosts(filter: 'all' | 'public' | 'private', voterKey: string | null): Promise<PostDto[]>`
    - `listPublicPosts(voterKey: string | null): Promise<PublicPostDto[]>` (omits all private avatar fields — author `displayName` only!)
    - `createPost(authorId: string, input: CreatePostInput): Promise<PostDto>`
    - `updatePost(id: string, input: UpdatePostInput): Promise<PostDto | null>` (either partner can edit or flip `isPublic`!)
    - `deletePost(id: string): Promise<boolean>`
    - `toggleLike(postId: string, voterKey: string, isAuthenticated: boolean): Promise<PostLikeResponse | null>` (returns `null` -> `404` when `!isAuthenticated` and post is private!)
  - `TimelineService` + `TimelineRepository` (`createPgTimelineRepository`, `createInMemoryTimelineRepository`):
    - `listTimeline(): Promise<TimelineItemDto[]>` (sorted descending by `eventDate`, then `createdAt`)
    - `listPublicTimeline(): Promise<PublicTimelineItemDto[]>` (omits all private avatar fields!)
    - `createTimelineItem(authorId: string, input: CreateTimelineItemInput): Promise<TimelineItemDto>`
    - `updateTimelineItem(id: string, input: UpdateTimelineItemInput): Promise<TimelineItemDto | null>`
    - `deleteTimelineItem(id: string): Promise<boolean>`
  - Routes:
    - `GET /api/posts`, `POST /api/posts`, `PATCH /api/posts/:id`, `DELETE /api/posts/:id` (`requireAuth`)
    - `POST /api/posts/:id/like` (`resolveAuth` optional; rate-limited 30 req/min/IP; sets `HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000` `nos_visitor` UUID cookie if unauthenticated and cookie absent; toggles like!)
    - `GET /api/timeline`, `POST /api/timeline`, `PATCH /api/timeline/:id`, `DELETE /api/timeline/:id` (`requireAuth`)

- [ ] **Step 1: Write failing integration tests for Posts, Anonymous Likes, Visibility Flip & Timeline (Review Focus #1 & #3)**

Create `apps/api/src/routes/posts.routes.test.ts`:
- Thiago creates a private post with an uploaded photo -> unauthenticated `GET /api/media/:photoId` returns `401`; Nathaly flips `isPublic: true` via `PATCH /api/posts/:id` -> unauthenticated `GET /api/media/:photoId` now returns `200`; Thiago flips `isPublic: false` -> unauthenticated `GET /api/media/:photoId` IMMEDIATELY returns `401` again!
- Rejects attaching a `private_avatar`-scoped media ID to a post (`400`).
- Unauthenticated `POST /api/posts/:id/like` on public post returns `{ liked: true, likeCount: 1 }` and sets `HttpOnly` `nos_visitor` cookie; repeating with same cookie toggles `{ liked: false, likeCount: 0 }`; different visitor increments independently (`likeCount: 1` -> `2`).
- Unauthenticated `POST /api/posts/:privatePostId/like` returns `404` (no existence disclosure).
- Authenticated `GET /api/posts?visibility=private` returns only private posts; `visibility=all` returns both.

Create `apps/api/src/routes/timeline.routes.test.ts`:
- CRUD lifecycle for timeline items with `eventDate`, `locationName`, `lat`/`lng`, `description`, `mediaIds`, `isPublic`, sorted reverse-chronologically by `eventDate`.
- Unauthenticated access to `/api/timeline` returns `401`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test --workspace=@nos/api`
Expected: FAIL because `posts` and `timeline` services/routes do not exist.

- [ ] **Step 3: Implement `posts.service.ts`, `posts.routes.ts`, `timeline.service.ts`, `timeline.routes.ts`, and wire into `app.ts`**

Ensure `POST /api/posts` and `POST /api/timeline` validate every `mediaId` exists with matching visibility scope (`'post'` / `'timeline'`) so a caller cannot attach a `'private_avatar'` media ID to a public post!

- [ ] **Step 4: Run all API tests & typecheck**

Run: `npm test --workspace=@nos/api; npm run typecheck --workspace=@nos/api`
Expected: PASS with 0 TS errors.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src
git commit -m "feat(api): add public/private posts feed, anonymous likes, and couple timeline"
```

---

### Task 4: Public Showcase, Counters, Couple Settings & Dynamic OpenGraph (`apps/api`)

**Files:**
- Create: `apps/api/src/services/showcase.service.ts`
- Create: `apps/api/src/services/showcase.test-helpers.ts`
- Create: `apps/api/src/routes/showcase.routes.ts`
- Modify: `apps/api/src/routes/spa.routes.ts`
- Modify: `apps/api/src/app.ts`
- Test: `apps/api/src/services/showcase.service.test.ts`
- Test: `apps/api/src/routes/showcase.routes.test.ts`

**Interfaces:**
- Consumes: `@nos/shared` (`computeCounterDays`, `createCounterSchema`, `updateCounterSchema`, `updateCoupleSettingsSchema`), `auth.plugin.ts` (`requireAuth`, `resolveAuth`), `PostsService.listPublicPosts`, `TimelineService.listPublicTimeline`, `MediaRepository` (verifies `publicCoverMediaId` has `scope === 'public_cover'`), `schema.ts` (`coupleSettings`, `counters`).
- Produces:
  - `ShowcaseRepository` + `createPgShowcaseRepository(db)` + `createInMemoryShowcaseRepository()`
  - `ShowcaseService`:
    - `getCoupleSettings(): Promise<CoupleSettingsDto>`
    - `updateCoupleSettings(input: UpdateCoupleSettingsInput): Promise<CoupleSettingsDto>`
    - `listCounters(onlyPublic: boolean, now?: Date): Promise<CounterDto[]>`
    - `createCounter(input: CreateCounterInput, now?: Date): Promise<CounterDto>`
    - `updateCounter(id: string, input: UpdateCounterInput, now?: Date): Promise<CounterDto | null>`
    - `resetCounter(id: string, now?: Date): Promise<CounterDto | null>` (updates `referenceDate` to today `YYYY-MM-DD`; rejects non-`since_reset` counters with `400`)
    - `deleteCounter(id: string): Promise<boolean>`
    - `getPublicShowcase(voterKey: string | null, now?: Date): Promise<PublicShowcaseDto>` (composes `getCoupleSettings` + `listCounters(true)` + `postsService.listPublicPosts(voterKey)` + `timelineService.listPublicTimeline()` — strictly zero private avatars!)
  - Routes:
    - `GET /api/public/showcase` (unauthenticated OK; reads optional `nos_visitor` or `authUser` to compute `likedByMe`)
    - `GET /api/settings`, `PATCH /api/settings` (`requireAuth`)
    - `GET /api/counters`, `POST /api/counters`, `PATCH /api/counters/:id`, `POST /api/counters/:id/reset`, `DELETE /api/counters/:id` (`requireAuth`)
  - Updated `spa.routes.ts`: injects dynamic `og:description` (from `publicSubtitle`) and `og:image` (`https://nos.tccodes.com.br/api/media/:coverId` when `publicCoverMediaId` is set) on BOTH `/` and `/index.html`!

- [ ] **Step 1: Write failing tests for ShowcaseService, Counters, Settings & Dynamic OG (Review Focus #5)**

Create `apps/api/src/services/showcase.service.test.ts` and `apps/api/src/routes/showcase.routes.test.ts`:
- `GET /api/public/showcase` returns ONLY `is_public = true` counters, posts, and timeline items; asserts response payload contains zero `avatarUrl`, `avatarMediaId`, or `activeFrame` properties even when users have private avatars set.
- Authenticated `POST /api/counters`, `PATCH /api/counters/:id`, `POST /api/counters/:id/reset` (sets `since_reset` counter to today -> `days === 0`; returns `400` on `count_up` counter), `DELETE /api/counters/:id`.
- Unauthenticated `GET/PATCH /api/settings` and `POST /api/counters` return `401`.
- Rejects setting `publicCoverMediaId` pointing to a `private_avatar` media file (`400`).
- `spa.routes.ts` injects custom `og:description` and `og:image` on BOTH `GET /` and `GET /index.html` when `getPublicOgMeta` returns them (properly HTML-escaped against XSS!).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test --workspace=@nos/api`
Expected: FAIL because `showcase.service.ts` and `showcase.routes.ts` do not exist yet.

- [ ] **Step 3: Implement `showcase.service.ts`, `showcase.routes.ts`, dynamic OG in `spa.routes.ts`, and wire into `app.ts`**

Implement cleanly with proper HTML attribute escaping for dynamic OG strings (`escapeHtmlAttr`) and explicit `app.get('/index.html', ...)` handler in `spa.routes.ts` (resolving the Phase 0 deferred minor!).

- [ ] **Step 4: Run all API tests & typecheck**

Run: `npm test --workspace=@nos/api; npm run typecheck --workspace=@nos/api`
Expected: PASS with 0 TS errors.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src
git commit -m "feat(api): add public showcase, configurable counters, couple settings, and dynamic OG"
```

---

### Task 5: Avatars & Customizable Frame Studio API (`apps/api`)

**Files:**
- Create: `apps/api/src/services/avatar.service.ts`
- Create: `apps/api/src/routes/avatar.routes.ts`
- Modify: `apps/api/src/cli/seed.ts` (idempotently seed the 6 built-in Neon Suave preset frames from `@nos/shared`)
- Modify: `apps/api/src/app.ts`
- Modify: `apps/api/src/server.ts` (wire all Phase 1 PG repositories into `buildApp`!)
- Test: `apps/api/src/routes/avatar.routes.test.ts`

**Interfaces:**
- Consumes: `PRESET_AVATAR_FRAMES`, `createAvatarFrameSchema`, `updatePartnerAvatarSchema`, `usernameSchema` from `@nos/shared`; `requireAuth` from `auth.plugin.ts`; `MediaRepository` (verifies `avatarMediaId` has `scope === 'private_avatar'` and `overlayMediaId` has `scope === 'private_frame'`).
- Produces:
  - `AvatarService` + `AvatarRepository` (`createPgAvatarRepository`, `createInMemoryAvatarRepository`):
    - `seedPresetFrames(): Promise<void>`
    - `listPartnerProfiles(): Promise<PartnerAvatarProfile[]>` (always returns `thiago` & `nathaly`)
    - `updatePartnerAvatar(targetUsername: CoupleUsername, input: UpdatePartnerAvatarInput): Promise<PartnerAvatarProfile>`
    - `listFrames(): Promise<AvatarFrameDto[]>`
    - `createCustomFrame(createdBy: string, input: CreateAvatarFrameInput): Promise<AvatarFrameDto>`
    - `deleteCustomFrame(id: string): Promise<'deleted' | 'not_found' | 'cannot_delete_preset'>` (clears `activeFrameId` on any user wearing it inside a transaction before deleting!)
  - Routes (ALL strictly `requireAuth`):
    - `GET /api/avatars/profiles`
    - `PATCH /api/avatars/profiles/:username` (either partner updates either partner!)
    - `GET /api/avatars/frames`
    - `POST /api/avatars/frames`
    - `DELETE /api/avatars/frames/:id`

- [ ] **Step 1: Write failing tests for Avatar Profiles, Cross-Editing & Custom Frames (Review Focus #4)**

Create `apps/api/src/routes/avatar.routes.test.ts`:
- Unauthenticated requests to `/api/avatars/profiles` and `/api/avatars/frames` return `401`.
- Authenticated `thiago` updates `nathaly`'s avatar (`avatarMediaId` with scope `private_avatar`) AND `activeFrameId` -> `GET /api/avatars/profiles` reflects updated photo/frame for Nathaly; rejects attaching a `post`-scoped media ID as avatar (`400`).
- Creating a custom CSS/SVG frame (gradient + badge `"T+N"`) and a custom PNG overlay frame (`overlayMediaId` with scope `private_frame`) both succeed with `201`.
- `DELETE /api/avatars/frames/:presetId` returns `400` (cannot delete built-in preset).
- `DELETE /api/avatars/frames/:customId` while `nathaly` is wearing it succeeds (`200`), removes the frame, and resets `nathaly`'s `activeFrame` to `null` cleanly without breaking `GET /api/avatars/profiles`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test --workspace=@nos/api`
Expected: FAIL because `avatar.service.ts` and `avatar.routes.ts` do not exist.

- [ ] **Step 3: Implement `avatar.service.ts`, `avatar.routes.ts`, preset seeding in `seed.ts`, and wire all Phase 1 PG repos into `app.ts` & `server.ts`**

Ensure `server.ts` instantiates `createPgMediaRepository`, `createPgShowcaseRepository`, `createPgPostsRepository`, `createPgTimelineRepository`, and `createPgAvatarRepository`, plus seeds preset frames idempotently on `npm run db:seed`!

- [ ] **Step 4: Run all API tests, typecheck & build**

Run: `npm test --workspace=@nos/api; npm run typecheck --workspace=@nos/api; npm run build --workspace=@nos/api`
Expected: All API tests PASS, 0 TS errors, clean `dist/` build.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src
git commit -m "feat(api): add private avatar profiles, preset/custom frame studio, and server wiring"
```

---

### Task 6: Frontend — Live Public Showcase (`/`), Counters Manager & Public/Private Feed (`apps/web`)

**Files:**
- Modify: `apps/web/src/lib/api.ts` (add `apiUploadImage(file, scope)`)
- Create: `apps/web/src/components/FramedAvatar.tsx`
- Create: `apps/web/src/components/PhotoLightbox.tsx`
- Create: `apps/web/src/components/CounterStrip.tsx`
- Create: `apps/web/src/components/PostCard.tsx`
- Modify: `apps/web/src/pages/PublicHomePage.tsx`
- Create: `apps/web/src/pages/HomePage.tsx`
- Modify: `apps/web/src/App.tsx` (use new `HomePage` at `/app`)
- Test: `apps/web/src/components/FramedAvatar.test.tsx`
- Test: `apps/web/src/pages/PublicHomePage.test.tsx`
- Test: `apps/web/src/pages/HomePage.test.tsx`

**Interfaces:**
- Consumes: Phase 1 DTOs from `@nos/shared`; endpoints `/api/public/showcase`, `/api/counters/*`, `/api/posts/*`, `/api/media/upload`, `/api/avatars/profiles`.
- Produces:
  - `<FramedAvatar displayName avatarUrl frame size />`: renders circular avatar photo (or initials fallback) wrapped in CSS/SVG frame (`solid | gradient | double | dashed | glow` + optional corner badge) OR transparent PNG overlay image (`frame.overlayUrl`).
  - `<CounterStrip counters onReset? onEdit? />`: responsive counter grid handling 4-digit counts cleanly at 390px viewport (`p-3 sm:p-4`, `text-[22px] sm:text-[30px] tabular-nums-nos`), accent border/text in pink/blue/green, optional 1-tap **"Nos vimos hoje"** reset button on `since_reset` counters.
  - `<PublicHomePage />`: live public cover image (if set) or OLED `T + N` initials fallback, public counters, WAI-ARIA tabs (`id`, `aria-controls`, `aria-labelledby`, ArrowLeft/ArrowRight switching) for public **Posts** (with optimistic toggleable heart like button `aria-pressed`) and public **Linha do Tempo** — NEVER renders private avatars!
  - `<HomePage />`: private **Início** with full Counters manager (create/edit/delete/toggle public/reset), Post Composer (text + multi-photo upload preview + Público/Privado toggle), filter pills (`Todos`, `Públicos`, `Privados`), inline visibility toggle per post, delete confirmation, and `<FramedAvatar />`.

- [ ] **Step 1: Write failing tests for `<FramedAvatar />`, `<PublicHomePage />`, and `<HomePage />` (Review Focus #5)**

Create:
- `apps/web/src/components/FramedAvatar.test.tsx`: renders photo + gradient ring + corner badge; renders PNG overlay `<img>` when `overlayUrl` is present; renders initials fallback when `avatarUrl` is null.
- `apps/web/src/pages/PublicHomePage.test.tsx`:
  - Fetches `GET /api/public/showcase`, displays dedicated public cover image (and zero private avatar `<img>` tags), renders 4-digit counter (`1245`), toggles public post like via `POST /api/posts/:id/like` updating `aria-pressed` and count, switches to `Linha do Tempo` tab via click & ArrowRight key.
- `apps/web/src/pages/HomePage.test.tsx`:
  - Fetches counters + posts + partner avatars; triggers 1-tap reset (`POST /api/counters/:id/reset`), filters `Públicos` vs `Privados`, creates a new post (`POST /api/posts`), and toggles visibility (`PATCH /api/posts/:id`).
- Update `apps/web/src/App.test.tsx` if needed to mock `GET /api/public/showcase` / `/api/posts` / `/api/counters` cleanly.

- [ ] **Step 2: Run frontend tests to verify they fail**

Run: `npm test --workspace=@nos/web`
Expected: FAIL because new components/pages and live wiring do not exist yet.

- [ ] **Step 3: Implement components and live `PublicHomePage` + `HomePage`**

Follow `DESIGN.md` strictly:
- Solid `#FF4D94` primary buttons MUST use `#050507` dark ink (`nos-btn-primary`).
- Error banners MUST use neutral high-contrast `bg-[var(--nos-elevated)]` + `text-[var(--nos-ink-primary)]` (never pink).
- All interactive buttons >= 44×44px, inputs >= 16px, zero emojis as UI icons (`lucide-react` only).

- [ ] **Step 4: Run frontend tests & typecheck**

Run: `npm test --workspace=@nos/web; npm run typecheck --workspace=@nos/web`
Expected: All web tests PASS with 0 TS errors.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): wire live public showcase, counters manager, FramedAvatar, and couple feed"
```

---

### Task 7: Frontend — Couple Timeline, Avatar & Frame Studio, Public Cover Settings & Docker Verification

**Files:**
- Create: `apps/web/src/lib/media.ts` (1:1 circular canvas crop/export to Blob for avatar uploads)
- Create: `apps/web/src/pages/NosPage.tsx` (Chronological Timeline grouped by Year/Month + create/edit/delete/visibility toggle + photo lightbox)
- Create: `apps/web/src/pages/AvatarStudioPage.tsx` (Thiago/Nathaly switcher, 1:1 photo upload/crop, 6 built-in preset gallery, custom CSS/SVG & PNG overlay frame creator + delete custom frame)
- Create: `apps/web/src/pages/ShowcaseSettingsPage.tsx` (Dedicated public cover photo upload, public subtitle & `regionCity` config)
- Modify: `apps/web/src/pages/PrivateShellPages.tsx` (update `HubPage` with live `<FramedAvatar />` for logged-in user + links to `/app/hub/avatares` & `/app/hub/vitrine`)
- Modify: `apps/web/src/App.tsx` (wire `NosPage`, `/app/hub/avatares`, `/app/hub/vitrine`)
- Test: `apps/web/src/pages/NosPage.test.tsx`
- Test: `apps/web/src/pages/AvatarStudioPage.test.tsx`

**Interfaces:**
- Consumes: `/api/timeline/*`, `/api/avatars/profiles/*`, `/api/avatars/frames/*`, `/api/settings`, `/api/media/upload`, `<FramedAvatar />`, `<PhotoLightbox />`.
- Produces:
  - Complete Phase 1 user experience across `/`, `/app`, `/app/nos`, `/app/hub`, `/app/hub/avatares`, `/app/hub/vitrine`.
  - Verified Linux Docker build (`docker build -t nos-app:phase1-test .`) confirming `sharp` native Linux binary loads cleanly in the `--omit=dev` runner image!

- [ ] **Step 1: Write failing tests for `NosPage` (Timeline) & `AvatarStudioPage`**

Create:
- `apps/web/src/pages/NosPage.test.tsx`: renders timeline items grouped by Year/Month, toggles `Público`/`Privado` via `PATCH /api/timeline/:id`, creates a new milestone with title/date/location/description via `POST /api/timeline`.
- `apps/web/src/pages/AvatarStudioPage.test.tsx`: switches between Thiago and Nathaly tabs, applies a preset frame to Nathaly via `PATCH /api/avatars/profiles/nathaly`, creates a custom frame (`POST /api/avatars/frames`) with gradient colors + badge text `"T+N"`, and deletes a custom frame (`DELETE /api/avatars/frames/:id`) while preset frames do not offer delete.

- [ ] **Step 2: Run frontend tests to verify they fail**

Run: `npm test --workspace=@nos/web`
Expected: FAIL because `NosPage.tsx` and `AvatarStudioPage.tsx` do not exist yet.

- [ ] **Step 3: Implement `media.ts`, `NosPage.tsx`, `AvatarStudioPage.tsx`, `ShowcaseSettingsPage.tsx`, and wire routes in `PrivateShellPages.tsx` & `App.tsx`**

Implement cleanly following `DESIGN.md` (OLED dark cards, neutral error alerts, `tabular-nums` for dates, 44×44px controls, accessible labels).

- [ ] **Step 4: Run full workspace verification & Docker `sharp` build check**

Run:
1. `npm test` (all workspaces: `@nos/shared`, `@nos/api`, `@nos/web`)
2. `npm run typecheck` (all workspaces)
3. `npm run build` (all workspaces)
4. `docker build -t nos-app:phase1-test .`
5. `docker run --rm nos-app:phase1-test node -e "import('sharp').then(m => console.log('SHARP_OK', typeof m.default))"` (proves `sharp` Linux runtime loads cleanly inside `--omit=dev` container!)

Expected: All tests pass, 0 TS errors, clean production build, Docker build succeeds, `SHARP_OK function` prints with exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): add couple timeline, avatar & frame studio, and public showcase settings"
```
