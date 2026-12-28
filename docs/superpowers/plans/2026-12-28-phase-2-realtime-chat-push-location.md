# Nós (`nos.tccodes.com.br`) — Phase 2: Realtime Chat, Web Push & OwnTracks Live Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver real-time 1:1 couple chat with photos and media gallery, Web Push notifications (VAPID with editable quick-send presets & custom messages for iPhone 17 Pro + Galaxy S), and the live couple map with OwnTracks HTTP ingestion (economic `Significant` mode + native `setWaypoints` sync + 20-place CoreLocation geofencing with anti-drift hysteresis).

**Architecture:** Extends the merged Phase 0+1 TypeScript monorepo with Drizzle migration `0002_phase2_realtime_push_location.sql`, an authenticated Fastify WebSocket hub (`@fastify/websocket` at `/api/ws`), a central `web-push` VAPID notification service with automatic `404`/`410` subscription pruning, a private chat API + media gallery, an OwnTracks HTTP webhook + unified geofencing/hysteresis engine + `.otrc` generator, and Neon Suave OLED React views for **Início** quick push, **Chat**, **Mapa** (dark Leaflet), and **Hub → Notificações**.

**Tech Stack:** TypeScript 5.8, Zod 3, Fastify 5, `@fastify/websocket`, `web-push`, Drizzle ORM + PostgreSQL, React 19, Tailwind CSS v4, `leaflet`, `lucide-react`, Vitest 3, Testing Library, Docker (`node:22-slim`).

**Spec:** [docs/superpowers/specs/2026-12-28-nos-couple-app-design.md](../specs/2026-12-28-nos-couple-app-design.md)

---

## Global Constraints

- **Domain:** `nos.tccodes.com.br` (used in `.otrc` OwnTracks webhook URL `https://nos.tccodes.com.br/api/location/owntracks` and push deep links).
- **Privacy & Isolation:**
  - ALL chat, notification, WebSocket (`/api/ws`), and location-overview/saved-place routes are strictly `requireAuth` (`401` unauthenticated).
  - Chat photos MUST be uploaded with `visibilityScope = 'private_chat'` (never publicly readable via `/api/media/:id`).
  - `POST /api/location/owntracks` authenticates exclusively via per-user secret tokens (`OWNTRACKS_TOKEN_THIAGO`, `OWNTRACKS_TOKEN_NATHALY`) compared in constant time via SHA-256 + `crypto.timingSafeEqual` (accepting `Authorization: Bearer <token>` or OwnTracks HTTP Basic Auth password).
  - `location_history` auto-prunes records older than 7 days.
- **OwnTracks Economic Mode & iOS 17 Pro / Galaxy S Limits:**
  - Maximum **20 active saved places** (`MAX_SAVED_PLACES = 20`, matching iOS CoreLocation hard limit).
  - `.otrc` exports configure OwnTracks HTTP mode (`mode: 3`), economic monitoring (`monitoring: 1` Significant), and remote commands enabled (`cmd: true`) so `setWaypoints` and `reportLocation` work automatically.
  - Geofence hysteresis: ignore coordinate-based readings with `accuracy > 100m`, require `distance <= radiusMeters` to enter and `distance > radiusMeters + 35m` to exit, and enforce a 3-minute cooldown per `(userId, placeId)` with native `_type: 'transition'` deduplication.
- **Visual Direction (`Neon Suave` OLED iOS-Native per `DESIGN.md`):** `#050507` canvas, `#101015` surface, `#181822` elevated, `#FF4D94` primary pink with `#050507` dark ink on solid neon fills, `#FF85B8` / `#7DD3FC` / `#6EE7B7` accessible colored text on dark surfaces, neutral high-contrast error alerts (never pink for errors), `Space Grotesk` + `Inter` (`tabular-nums`), min `44×44px` tap targets, `16px` input floor, text floor `>= 11px`, `env(safe-area-inset-*)`, zero emojis as UI icons (`lucide-react` only).

## Review Focus

1. **OwnTracks token authentication & private boundary enforcement:** `POST /api/location/owntracks` with missing, malformed, or wrong Bearer/Basic token must return `401`; unauthenticated requests to `/api/ws`, `/api/chat/*`, `/api/notifications/*`, `/api/push/*`, `/api/location/overview`, `/api/location/places`, and `/api/media/:chatPhotoId` must all return `401`. *(Pinned in Task 2, Task 3 & Task 4)*
2. **Geofencing drift, hysteresis, cooldown & native-transition deduplication:** Location pings with `accuracy > 100m` never trigger enter/exit alerts; stepping outside `radius` inside the `+35m` exit hysteresis band does not trigger exit; a native `_type: 'transition' (enter)` followed immediately by a `_type: 'location'` inside the place (or rapid boundary bounce within 3 minutes) fires **exactly 1** push notification. *(Pinned in Task 4)*
3. **20-place CoreLocation cap & `setWaypoints` / `reportLocation` sync:** Adding a 21st saved place returns `400`; creating/updating/deleting a saved place sets `pendingWaypointsSync = true` on both users and delivers a `setWaypoints` command array on each user's next OwnTracks HTTP response, clearing the flag once delivered. *(Pinned in Task 4)*
4. **Chat media scope enforcement, focus-aware push & stale subscription pruning:** `POST /api/chat/messages` rejects any `mediaId` with `visibilityScope !== 'private_chat'` (`400`), suppresses Web Push when the recipient has an active focused chat WebSocket, sends Web Push when unfocused, and automatically deletes subscriptions returning `404`/`410` from `web-push`. *(Pinned in Task 2 & Task 3)*
5. **Client resilience on iPhone 17 Pro Safari & Leaflet lifecycle:** `NotificationsPage` gracefully handles browsers where `Notification` or `PushManager` is missing (iOS Safari prior to "Add to Home Screen") showing the standalone install guide; `ChatPage` releases `chat_focus` and unsubscribes WebSocket handlers on unmount; `MapaPage` destroys the Leaflet map cleanly on unmount with zero leaks. *(Pinned in Task 5, Task 6 & Task 7)*

---

## File Structure Map

```text
packages/shared/src/
├── index.ts                                       # Re-export Phase 2 realtime/push/chat/location contracts
├── realtime.ts                                    # Zod schemas, WS events, DEFAULT_QUICK_NOTIFICATIONS, haversineMeters
└── realtime.test.ts

apps/api/
├── drizzle/
│   └── 0002_phase2_realtime_push_location.sql     # push_subscriptions, quick_notifications, notification_logs, saved_places, location_states, location_history, chat_messages, chat_message_media
├── src/
│   ├── db/schema.ts                               # Extend with Phase 2 tables
│   ├── cli/seed.ts                                # Idempotently seed DEFAULT_QUICK_NOTIFICATIONS
│   ├── services/
│   │   ├── realtime.hub.ts                        # Authenticated WS connection registry, chat-focus tracking, broadcast
│   │   ├── realtime.hub.test.ts
│   │   ├── push.service.ts                        # web-push VAPID sender, 404/410 pruning, quick presets, history
│   │   ├── push.test-helpers.ts
│   │   ├── chat.service.ts                        # 1:1 messages CRUD, pagination, read receipts, chat media gallery
│   │   ├── chat.test-helpers.ts
│   │   ├── location.service.ts                    # OwnTracks ingestion, hysteresis/cooldown geofencing, setWaypoints, .otrc builder
│   │   ├── location.service.test.ts
│   │   └── location.test-helpers.ts
│   ├── routes/
│   │   ├── ws.routes.ts                           # GET /api/ws authenticated WebSocket upgrade
│   │   ├── push.routes.ts                         # /api/push/* & /api/notifications/*
│   │   ├── push.routes.test.ts
│   │   ├── chat.routes.ts                         # /api/chat/messages, /api/chat/read, /api/chat/media
│   │   ├── chat.routes.test.ts
│   │   ├── location.routes.ts                     # POST /api/location/owntracks + authenticated /api/location/*
│   │   └── location.routes.test.ts
│   ├── app.ts                                     # Register @fastify/websocket & Phase 2 routes
│   └── server.ts                                  # Wire RealtimeHub + Phase 2 PG repos

apps/web/src/
├── context/
│   └── RealtimeContext.tsx                        # Authenticated WS client with reconnect, pub/sub & chat_focus
├── lib/
│   └── push.ts                                    # VAPID base64url helper, PushManager subscribe/unsubscribe, iOS standalone detect
├── components/
│   └── QuickPushBar.tsx                           # Quick-send preset pills + custom push composer for HomePage
├── pages/
│   ├── HomePage.tsx                               # Replace Phase 0 notification placeholder with live QuickPushBar
│   ├── NotificationsPage.tsx                      # /app/hub/notificacoes: Push setup, iOS guide, preset CRUD, history log
│   ├── NotificationsPage.test.tsx
│   ├── ChatPage.tsx                               # /app/chat: real-time 1:1 chat, photo upload, read receipts, Mídia tab
│   ├── ChatPage.test.tsx
│   ├── MapaPage.tsx                               # /app/mapa: dark Leaflet map, framed avatar pins, 20-place manager, OwnTracks .otrc setup
│   ├── MapaPage.test.tsx
│   ├── PrivateShellPages.tsx                      # Remove ChatPage/MapaPage stubs; add Notificações link to HubPage
│   └── App.tsx                                    # Wrap /app in RealtimeProvider; wire ChatPage, MapaPage, /app/hub/notificacoes
```

---

### Task 1: Shared Phase 2 Contracts (`@nos/shared`) & Drizzle Schema + Migration (`apps/api`)

**Files:**
- Create: `packages/shared/src/realtime.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/src/realtime.test.ts`
- Modify: `apps/api/src/db/schema.ts`
- Create: `apps/api/drizzle/0002_phase2_realtime_push_location.sql` (generated via `drizzle-kit generate`)
- Modify: `apps/api/drizzle/meta/_journal.json`

**Interfaces:**
- Consumes: `COUPLE_USERNAMES`, `CoupleUsername`, `MAX_SAVED_PLACES`, `mediaAttachmentSchema` from `@nos/shared`; existing tables in `apps/api/src/db/schema.ts`.
- Produces (from `@nos/shared`):
  - `quickNotificationIconSchema` (`'heart' | 'sparkles' | 'phone' | 'message' | 'sun' | 'moon' | 'coffee' | 'flame'`), `pushSubscriptionInputSchema`, `createQuickNotificationSchema`, `updateQuickNotificationSchema`, `sendCustomNotificationSchema`, `quickNotificationDtoSchema`, `notificationLogDtoSchema`, `DEFAULT_QUICK_NOTIFICATIONS` (4 deterministic RFC-4122 UUIDs `00000000-0000-4000-b000-000000000001`..`04` for idempotent seeding!).
  - `createChatMessageSchema` (enforcing non-empty trimmed `body` OR `mediaIds.length >= 1`, max 10 photos), `chatMessageDtoSchema`, `chatMediaItemDtoSchema`.
  - `placeColorSchema` (`'pink' | 'blue' | 'green'`), `createSavedPlaceSchema` (`radiusMeters` int `50..2000` default `150`, `lat` `-90..90`, `lng` `-180..180`), `updateSavedPlaceSchema`, `savedPlaceDtoSchema`, `partnerLocationDtoSchema`, `locationOverviewDtoSchema`, `owntracksLocationSchema`, `owntracksTransitionSchema`.
  - `wsClientEventSchema`, `wsServerEventSchema` (discriminated unions on `type`).
  - `haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number` (accurate WGS84 mean earth radius `6371000` m).
- Produces (from `apps/api/src/db/schema.ts`):
  - Drizzle tables `pushSubscriptions`, `quickNotifications`, `notificationLogs`, `savedPlaces`, `locationStates`, `locationHistory`, `chatMessages`, `chatMessageMedia` + generated SQL migration `0002_phase2_realtime_push_location.sql`.

- [ ] **Step 1: Write failing unit tests in `packages/shared/src/realtime.test.ts`**

Test `haversineMeters` (0m for identical points, ~111,195m for 1° latitude, known SP landmark distance), `createChatMessageSchema` (rejects empty body + empty `mediaIds`, accepts photo-only or text-only), `createSavedPlaceSchema` (rejects radius `< 50` or `> 2000`, out-of-range coords), `DEFAULT_QUICK_NOTIFICATIONS` (4 unique deterministic UUIDs matching `quickNotificationDtoSchema`), and `wsClientEventSchema` / `wsServerEventSchema`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test --workspace=@nos/shared`
Expected: FAIL because `realtime.ts` does not exist yet.

- [ ] **Step 3: Implement `packages/shared/src/realtime.ts`, extend `apps/api/src/db/schema.ts`, and generate Drizzle migration**

Run `npx --workspace=@nos/api drizzle-kit generate --name phase2_realtime_push_location` and inspect `apps/api/drizzle/0002_phase2_realtime_push_location.sql` for clean table creation order & FKs.

- [ ] **Step 4: Build `@nos/shared`, run tests & typecheck**

Run: `npm run build --workspace=@nos/shared; npm test --workspace=@nos/shared; npm run typecheck --workspace=@nos/api`
Expected: PASS with 0 TS errors.

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/api/src/db/schema.ts apps/api/drizzle
git commit -m "feat(shared,api): add Phase 2 realtime/push/location contracts and Drizzle migration"
```

---

### Task 2: WebSocket Hub & Central Web Push Service (VAPID, Presets & Custom Notifications) (`apps/api`)

**Files:**
- Modify: `apps/api/package.json` (add runtime dependency `@fastify/websocket`)
- Create: `apps/api/src/services/realtime.hub.ts`
- Create: `apps/api/src/services/push.service.ts`
- Create: `apps/api/src/services/push.test-helpers.ts`
- Create: `apps/api/src/routes/ws.routes.ts`
- Create: `apps/api/src/routes/push.routes.ts`
- Modify: `apps/api/src/cli/seed.ts` & `apps/api/src/cli/seed.test.ts` (seed `DEFAULT_QUICK_NOTIFICATIONS` idempotently)
- Modify: `apps/api/src/app.ts`
- Test: `apps/api/src/services/realtime.hub.test.ts`
- Test: `apps/api/src/routes/push.routes.test.ts`

**Interfaces:**
- Consumes: `@nos/shared` (`DEFAULT_QUICK_NOTIFICATIONS`, push & WS schemas), `auth.plugin.ts` (`requireAuth`, `SESSION_COOKIE_NAME`), `AuthService` (`validateSession`), `web-push`, `AppEnv` (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`).
- Produces:
  - `RealtimeHub`:
    - `registerConnection(user: AuthUser, socket: WsLike): () => void`
    - `sendToUser(userId: string, event: WsServerEvent): void`
    - `broadcast(event: WsServerEvent): void`
    - `setChatFocused(userId: string, connId: string, focused: boolean): void`
    - `isChatFocused(userId: string): boolean`
    - `onTyping?: (sender: AuthUser, isTyping: boolean) => void`
  - `PushService` + `PushRepository` (`createPgPushRepository`, `createInMemoryPushRepository`):
    - `seedDefaultPresets(): Promise<void>`
    - `getVapidPublicKey(): string | null`
    - `upsertSubscription(userId: string, input: PushSubscriptionInput): Promise<void>`
    - `removeSubscription(userId: string, endpoint: string): Promise<void>`
    - `listPresets()`, `createPreset(input)`, `updatePreset(id, input)`, `deletePreset(id)`
    - `listHistory(limit?: number): Promise<NotificationLogDto[]>`
    - `notifyPartner(input: { senderId: string; recipientId: string; title: string; body: string; category: string; deepLink: string }): Promise<NotificationLogDto>` (persists log, emits `'notification_received'` on `RealtimeHub`, sends Web Push to all recipient subscriptions, and prunes any subscription whose push fails with statusCode `404` or `410`!)
    - `sendQuickPreset(senderId: string, presetId: string)` & `sendCustomNotification(senderId: string, input)` (resolves the *other* partner automatically!)
  - Routes:
    - `GET /api/ws` (validates `nos_session` cookie via `authService.validateSession`, rejects unauthenticated with `401` before upgrade, handles `ping`->`pong`, `chat_focus`, and `typing` relay!)
    - `GET /api/push/vapid-public-key`, `POST /api/push/subscribe`, `DELETE /api/push/subscribe` (`requireAuth`)
    - `GET/POST/PATCH/DELETE /api/notifications/presets`, `POST /api/notifications/presets/:id/send`, `POST /api/notifications/custom` (rate-limited 30 req/min), `GET /api/notifications/history` (`requireAuth`).

- [ ] **Step 1: Add `@fastify/websocket` to `apps/api/package.json` and install**

Add `"@fastify/websocket": "^11.0.1"` (compatible with Fastify 5) to `apps/api/package.json` and run `npm install`.

- [ ] **Step 2: Write failing tests for RealtimeHub, WebSocket Auth, Push Service & Routes (Review Focus #1 & #4)**

Create:
- `apps/api/src/services/realtime.hub.test.ts`: tracks multiple connections per user, keeps `isChatFocused(userId)` true until ALL focused connections blur or disconnect, broadcasts/unicasts serialized `WsServerEvent` JSON safely even if one socket throws.
- `apps/api/src/routes/push.routes.test.ts`:
  - Rejects unauthenticated `/api/push/*`, `/api/notifications/*`, and `/api/ws` with `401`.
  - Subscribes 2 devices for Nathaly; Thiago triggers `POST /api/notifications/presets/:id/send` and `POST /api/notifications/custom` -> both mock web-push deliveries receive `{ title, body, deepLink }`, log is persisted in `GET /api/notifications/history`, and when one endpoint returns `410 Gone`, that stale subscription is automatically deleted while the healthy subscription remains!
  - Full CRUD for quick notification presets.

- [ ] **Step 3: Run tests to verify they fail**

Run: `npm test --workspace=@nos/api`
Expected: FAIL because `realtime.hub.ts`, `push.service.ts`, and routes do not exist.

- [ ] **Step 4: Implement `realtime.hub.ts`, `push.service.ts`, `push.test-helpers.ts`, `ws.routes.ts`, `push.routes.ts`, update `seed.ts`/`seed.test.ts` and `app.ts`**

Validate WebSocket `Origin` header in production (must match `APP_URL` origin if present, defending against cross-site WebSocket hijacking!), and keep `realtimeHub`/`pushService` optional in `BuildAppOptions` so existing tests stay green.

- [ ] **Step 5: Run all API tests & typecheck**

Run: `npm test --workspace=@nos/api; npm run typecheck --workspace=@nos/api`
Expected: PASS with 0 TS errors.

- [ ] **Step 6: Commit**

```bash
git add apps/api package-lock.json
git commit -m "feat(api): add authenticated WebSocket hub and VAPID Web Push notification service"
```

---

### Task 3: Private 1:1 Couple Chat API (`apps/api`)

**Files:**
- Create: `apps/api/src/services/chat.service.ts`
- Create: `apps/api/src/services/chat.test-helpers.ts`
- Create: `apps/api/src/routes/chat.routes.ts`
- Modify: `apps/api/src/app.ts`
- Test: `apps/api/src/routes/chat.routes.test.ts`

**Interfaces:**
- Consumes: `createChatMessageSchema`, `chatMessageDtoSchema`, `chatMediaItemDtoSchema` from `@nos/shared`; `requireAuth` from `auth.plugin.ts`; `MediaRepository` (`visibilityScope === 'private_chat'`); `RealtimeHub` (`broadcast`, `isChatFocused`); `PushService` (`notifyPartner`).
- Produces:
  - `ChatService` + `ChatRepository` (`createPgChatRepository`, `createInMemoryChatRepository`):
    - `listMessages(opts: { before?: string; limit?: number }): Promise<{ messages: ChatMessageDto[]; nextCursor: string | null }>`
    - `sendMessage(sender: AuthUser, input: CreateChatMessageInput): Promise<ChatMessageDto>` (validates all `mediaIds` exist with `visibilityScope === 'private_chat'` -> `400` otherwise; persists atomically; emits `'chat_message'` on `RealtimeHub`; invokes `pushService.notifyPartner` with `deepLink: '/app/chat'` ONLY when `!realtimeHub.isChatFocused(partnerId)`!)
    - `markPartnerMessagesRead(reader: AuthUser): Promise<{ readAt: string; updatedCount: number }>` (updates all messages where `senderId !== reader.id && readAt IS NULL`, broadcasts `'chat_read'` when `updatedCount > 0`)
    - `listSharedMedia(opts: { limit?: number }): Promise<ChatMediaItemDto[]>`
  - Routes (ALL `requireAuth`):
    - `GET /api/chat/messages`
    - `POST /api/chat/messages`
    - `POST /api/chat/read`
    - `GET /api/chat/media`

- [ ] **Step 1: Write failing tests in `apps/api/src/routes/chat.routes.test.ts` (Review Focus #1 & #4)**

Test:
- Unauthenticated `/api/chat/*` returns `401`.
- Uploading a `private_chat` photo + sending a photo message returns `201`, broadcasts `'chat_message'` on `RealtimeHub`, appears in `GET /api/chat/media`, AND unauthenticated `GET /api/media/:photoId` returns `401`!
- Rejects attaching a `post`-scoped or `private_avatar`-scoped media ID to a chat message with `400`.
- Suppresses Web Push when recipient has `isChatFocused(recipientId) === true`, and sends Web Push (deepLink `'/app/chat'`) when recipient is NOT focused!
- `POST /api/chat/read` marks only partner-sent messages read and broadcasts `'chat_read'`.
- Cursor pagination (`before` + `limit`) returns messages cleanly without duplicates.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test --workspace=@nos/api`
Expected: FAIL because `chat.service.ts` and `chat.routes.ts` do not exist.

- [ ] **Step 3: Implement `chat.service.ts`, `chat.test-helpers.ts`, `chat.routes.ts`, and wire into `app.ts`**

Ensure `sendMessage` never throws HTTP `500` if push delivery fails (catch & log push errors after the message is safely persisted and broadcast!).

- [ ] **Step 4: Run all API tests & typecheck**

Run: `npm test --workspace=@nos/api; npm run typecheck --workspace=@nos/api`
Expected: PASS with 0 TS errors.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src
git commit -m "feat(api): add real-time 1:1 couple chat, photo attachments, read receipts, and media gallery"
```

---

### Task 4: OwnTracks GPS Ingestion, Native Waypoints Sync, Hysteresis Geofencing & Saved Places API (`apps/api`)

**Files:**
- Create: `apps/api/src/services/location.service.ts`
- Create: `apps/api/src/services/location.test-helpers.ts`
- Create: `apps/api/src/routes/location.routes.ts`
- Modify: `apps/api/src/app.ts`
- Modify: `apps/api/src/server.ts` (wire `RealtimeHub`, `PushService`, `ChatService`, `LocationService` PG repos!)
- Test: `apps/api/src/services/location.service.test.ts`
- Test: `apps/api/src/routes/location.routes.test.ts`

**Interfaces:**
- Consumes: `MAX_SAVED_PLACES` (`20`), `APP_DOMAIN`, `haversineMeters`, location schemas from `@nos/shared`; `hashToken` from `crypto.ts`; `requireAuth` from `auth.plugin.ts`; `RealtimeHub` (`broadcast`); `PushService` (`notifyPartner`); `AppEnv` (`OWNTRACKS_TOKEN_THIAGO`, `OWNTRACKS_TOKEN_NATHALY`).
- Produces:
  - `LocationService` + `LocationRepository` (`createPgLocationRepository`, `createInMemoryLocationRepository`):
    - `authenticateOwntracksToken(rawToken: string): CoupleUsername | null` (constant-time SHA-256 `timingSafeEqual` against configured `OWNTRACKS_TOKEN_THIAGO` / `OWNTRACKS_TOKEN_NATHALY`)
    - `ingestOwntracksPayload(username: CoupleUsername, payload: unknown, now?: Date): Promise<OwnTracksRemoteCommand[]>`
      - Updates `location_states`, records `location_history`, prunes `location_history` older than 7 days (`now - 7d`).
      - Evaluates geofences with **accuracy <= 100m guard**, **+35m exit hysteresis**, **3-minute per-place cooldown**, and **native `_type: 'transition'` deduplication** against `insidePlaceIdsJson`.
      - Fires `pushService.notifyPartner` (`deepLink: '/app/mapa'`) on enter/exit when enabled & `!sharingPaused`, and broadcasts `'location_update'` over `RealtimeHub`.
      - Atomically drains `pendingWaypointsSync` (returning `{ _type: 'cmd', action: 'setWaypoints', waypoints: { _type: 'waypoints', waypoints: [...] } }`) and `pendingLocationRequest` (returning `{ _type: 'cmd', action: 'reportLocation' }`).
    - `getOverview(): Promise<LocationOverviewDto>` (returns both partners' states — redacting coords when `sharingPaused` — distance between them if both have unpaused coords, and all `savedPlaces`)
    - `createSavedPlace(input)` (enforces `< MAX_SAVED_PLACES` = `20` atomically -> `400` if full; sets `pendingWaypointsSync = true` on both users), `updateSavedPlace(id, input)` (sets `pendingWaypointsSync = true`), `deleteSavedPlace(id)` (sets `pendingWaypointsSync = true` and cleans `insidePlaceIds`!)
    - `requestPartnerRefresh(requesterUsername: CoupleUsername): Promise<void>` (sets `pendingLocationRequest = true` on the other partner)
    - `setSharingPaused(username: CoupleUsername, paused: boolean): Promise<void>`
    - `buildOtrcConfig(username: CoupleUsername): Record<string, unknown>` (`_type: 'configuration'`, `mode: 3`, `monitoring: 1`, `cmd: true`, `url: https://nos.tccodes.com.br/api/location/owntracks`, `username`, `password`)
  - Routes:
    - `POST /api/location/owntracks` (token-authenticated via Bearer or Basic Auth; rate-limited 120 req/min/IP; returns OwnTracks remote command JSON array `[]` or `[cmd, ...]`)
    - `GET /api/location/overview`, `POST /api/location/places`, `PATCH /api/location/places/:id`, `DELETE /api/location/places/:id`, `POST /api/location/request-refresh`, `PATCH /api/location/sharing`, `GET /api/location/owntracks-config` (`requireAuth`).

- [ ] **Step 1: Write failing tests in `location.service.test.ts` and `location.routes.test.ts` (Review Focus #1, #2 & #3)**

Test:
- `POST /api/location/owntracks` rejects missing/wrong Bearer and Basic Auth tokens with `401`, and accepts both valid Bearer and valid Basic Auth (`nathaly:<token>`).
- **Geofence hysteresis & anti-drift:**
  - Place at `(-23.5505, -46.6333)` with `radiusMeters: 150`:
    - Ping inside with `acc: 180` (>100m) -> **0** notifications!
    - Ping inside with `acc: 15` -> **1** `"chegou em Casa"` notification!
    - Ping at `170m` (outside `150m` but inside `150 + 35 = 185m` hysteresis) -> **0** exit notifications!
    - Ping at `210m` 1 minute later (within 3-min cooldown) -> suppressed by cooldown (or waits until cooldown elapsed); ping at `210m` 4 minutes later -> **1** `"saiu de Casa"` notification!
    - Native `_type: 'transition' (event: 'enter')` followed 5 seconds later by `_type: 'location'` inside `150m` -> **exactly 1** notification (deduplicated!).
- **History 7-day pruning:** pings older than 7 days are pruned on ingestion.
- **20-place cap & `setWaypoints`:** creating 20 places succeeds; 21st returns `400`; next OwnTracks HTTP checkin returns `[{ _type: 'cmd', action: 'setWaypoints', ... }]` and the checkin right after returns `[]`!
- **`sharingPaused`:** pauses alerts and hides coordinates in `GET /api/location/overview`.
- **`GET /api/location/owntracks-config`:** returns valid `.otrc` JSON with `Content-Disposition: attachment` for authenticated user (`401` unauthenticated).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test --workspace=@nos/api`
Expected: FAIL because `location.service.ts` and `location.routes.ts` do not exist.

- [ ] **Step 3: Implement `location.service.ts`, `location.test-helpers.ts`, `location.routes.ts`, wire into `app.ts` and `server.ts`**

Ensure `server.ts` instantiates `createRealtimeHub()`, `createPushService`, `createChatService`, and `createLocationService` cleanly (passing all into `buildApp`), and cleans up any WebSocket connections smoothly on `SIGINT`/`SIGTERM`.

- [ ] **Step 4: Run all API tests, typecheck & build**

Run: `npm test --workspace=@nos/api; npm run typecheck --workspace=@nos/api; npm run build --workspace=@nos/api`
Expected: All API tests PASS, 0 TS errors, clean `dist/` build.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src
git commit -m "feat(api): add OwnTracks ingestion, hysteresis geofencing, saved places, and Phase 2 server wiring"
```

---

### Task 5: Frontend — WebSocket Context, Quick Push Bar in `HomePage` & Notifications Settings (`/app/hub/notificacoes`) (`apps/web`)

**Files:**
- Create: `apps/web/src/context/RealtimeContext.tsx`
- Create: `apps/web/src/lib/push.ts`
- Create: `apps/web/src/components/QuickPushBar.tsx`
- Create: `apps/web/src/pages/NotificationsPage.tsx`
- Modify: `apps/web/src/pages/HomePage.tsx` (wire `<QuickPushBar />` replacing Phase 0 placeholder)
- Modify: `apps/web/src/pages/PrivateShellPages.tsx` (add link to `/app/hub/notificacoes` in `HubPage`)
- Modify: `apps/web/src/App.tsx` (wrap authenticated `/app` outlet with `<RealtimeProvider>` and add `/app/hub/notificacoes`)
- Test: `apps/web/src/pages/NotificationsPage.test.tsx`

**Interfaces:**
- Consumes: `/api/ws`, `/api/push/*`, `/api/notifications/*`, Phase 2 DTOs from `@nos/shared`.
- Produces:
  - `<RealtimeProvider>` + `useRealtime()` (`{ status, subscribe, send }`): opens WebSocket to `${wsProtocol}//${location.host}/api/ws` when authenticated, reconnects with capped exponential backoff, safely handles test environments where `WebSocket` is absent/mocked, and closes cleanly on logout/unmount.
  - `apps/web/src/lib/push.ts`: `urlBase64ToUint8Array`, `getPushSupportState()` (detects `'unsupported' | 'ios_needs_install' | 'ready'`), `subscribeToWebPush()`, `unsubscribeFromWebPush()`.
  - `<QuickPushBar />`: horizontal scrollable/wrapped row of editable quick-send buttons (`"Tô com saudade"`, `"Te amo"`, etc. with `lucide-react` icons — zero emojis!), expandable custom message input (`>= 16px`), instant neutral/green sent feedback, and link to `/app/hub/notificacoes`.
  - `<NotificationsPage />`: device Web Push activation toggle + tailored iPhone 17 Pro "Compartilhar → Adicionar à Tela de Início" card when `ios_needs_install`, preset manager (create/edit/delete), custom message form, and recent notifications log.

- [ ] **Step 1: Write failing tests in `apps/web/src/pages/NotificationsPage.test.tsx` (Review Focus #5)**

Test:
- Renders tailored iOS Home Screen install guidance without crashing when `PushManager` is missing on iOS Safari.
- Lists presets & history from `/api/notifications/presets` and `/api/notifications/history`, sends a preset (`POST /api/notifications/presets/:id/send`), creates a new preset (`POST /api/notifications/presets`), and sends a custom push (`POST /api/notifications/custom`).
- Suppresses empty states on initial load error and provides `"Tentar novamente"`.
- Update `HomePage.test.tsx` / `App.test.tsx` mocks cleanly for `/api/notifications/presets`.

- [ ] **Step 2: Run web tests to verify they fail**

Run: `npm test --workspace=@nos/web`
Expected: FAIL because `NotificationsPage.tsx` and `QuickPushBar.tsx` do not exist.

- [ ] **Step 3: Implement `RealtimeContext.tsx`, `push.ts`, `QuickPushBar.tsx`, `NotificationsPage.tsx`, and wire into `HomePage.tsx`, `PrivateShellPages.tsx`, and `App.tsx`**

Strictly follow `DESIGN.md` (neutral high-contrast error banners, `#050507` ink on solid `#FF4D94`, `>= 44×44px` tap targets, `16px` inputs, `lucide-react` icons only).

- [ ] **Step 4: Run web tests & typecheck**

Run: `npm test --workspace=@nos/web; npm run typecheck --workspace=@nos/web`
Expected: PASS with 0 TS errors.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): add RealtimeContext, QuickPushBar on Home, and Web Push settings page"
```

---

### Task 6: Frontend — Private Real-Time Couple Chat (`/app/chat`) with Photos & Media Gallery (`apps/web`)

**Files:**
- Create: `apps/web/src/pages/ChatPage.tsx`
- Modify: `apps/web/src/pages/PrivateShellPages.tsx` (remove `ChatPage` stub)
- Modify: `apps/web/src/App.tsx` (route `/app/chat` to `./pages/ChatPage`)
- Test: `apps/web/src/pages/ChatPage.test.tsx`

**Interfaces:**
- Consumes: `useRealtime()`, `useAuth()`, `apiFetch`, `apiUploadImage`, `<FramedAvatar />`, `<PhotoLightbox />`; endpoints `/api/chat/messages`, `/api/chat/read`, `/api/chat/media`, `/api/avatars/profiles`.
- Produces:
  - Full `<ChatPage />` with mounted WAI-ARIA `tablist`/`tabpanel` (`Conversa` & `Mídia`), real-time message delivery via `useRealtime().subscribe('chat_message', ...)`, read-receipt updates (`'chat_read'`), live partner typing indicator (`'chat_typing'`), `chat_focus` lifecycle signaling (sending `focused: true` on mount / `visibilitychange` visible and `focused: false` on unmount / hidden!), `POST /api/chat/read` on open & new incoming messages, multi-photo upload (`scope: 'private_chat'`, `Promise.allSettled`), `<PhotoLightbox />` on photo tap, cursor pagination `"Carregar mensagens anteriores"`, and safe-area iPhone composer (`16px` input floor, `>= 44×44px` buttons).

- [ ] **Step 1: Write failing tests in `apps/web/src/pages/ChatPage.test.tsx` (Review Focus #5)**

Test:
- Loads messages + partner framed avatar, marks partner messages read (`POST /api/chat/read`), sends `chat_focus: true` on mount and `chat_focus: false` on unmount!
- Sends text message (`POST /api/chat/messages`) and appends live incoming `'chat_message'` event without duplicating by `id`.
- Switches to `Mídia` tab (mounted WAI-ARIA `tabpanel`), loads `GET /api/chat/media`, and opens `<PhotoLightbox />` on photo tap.
- Suppresses empty state on initial fetch failure with retry button; handles partial photo upload failures via `Promise.allSettled`.

- [ ] **Step 2: Run web tests to verify they fail**

Run: `npm test --workspace=@nos/web`
Expected: FAIL because `ChatPage.tsx` does not exist.

- [ ] **Step 3: Implement `apps/web/src/pages/ChatPage.tsx`, update `PrivateShellPages.tsx` & `App.tsx`**

Ensure zero `window.alert`/`window.confirm`, neutral non-pink error banners, clean message bubble contrast (`#181822` partner bubble vs `#FF4D94`/18% tinted subtle border self bubble with crisp `#FAFAFC` text), and `tabular-nums-nos` timestamps.

- [ ] **Step 4: Run web tests & typecheck**

Run: `npm test --workspace=@nos/web; npm run typecheck --workspace=@nos/web`
Expected: PASS with 0 TS errors.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): build real-time 1:1 couple chat with photos, read receipts, and media gallery"
```

---

### Task 7: Frontend — Live Couple Map (`/app/mapa`), Saved Places, OwnTracks `.otrc` Setup & Docker Verification (`apps/web`)

**Files:**
- Modify: `apps/web/package.json` (add `leaflet` + `@types/leaflet`)
- Create: `apps/web/src/pages/MapaPage.tsx`
- Modify: `apps/web/src/pages/PrivateShellPages.tsx` (remove `MapaPage` stub; clean file down to `HubPage` only)
- Modify: `apps/web/src/App.tsx` (route `/app/mapa` to `./pages/MapaPage`)
- Test: `apps/web/src/pages/MapaPage.test.tsx`

**Interfaces:**
- Consumes: `useRealtime()`, `useAuth()`, `apiFetch`, `MAX_SAVED_PLACES`, `LocationOverviewDto`, `<FramedAvatar />`, `/api/location/*`, `/api/avatars/profiles`.
- Produces:
  - Full `<MapaPage />`:
    - Dark Leaflet map (`CartoDB Dark Matter` tiles `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png`, dark `#050507` container background) rendering framed avatar pins for both partners (escaping any user-provided display text cleanly when building `L.divIcon` HTML — zero XSS!) and translucent radius circles for every saved place, updating live on `'location_update'` WebSocket events, and calling `map.remove()` cleanly in `useEffect` cleanup!
    - Partner status cards showing live place badge (emerald green `"Em casa"`, etc.), relative timestamp, battery %, distance between Thiago & Nathaly, `"Pedir atualização"` (`POST /api/location/request-refresh`), and `"Pausar compartilhamento"` toggle (`PATCH /api/location/sharing`).
    - Saved Places panel with `X / 20` counter, create/edit/delete (inline confirmation), map-click coordinate picker + manual lat/lng, radius slider (`50m–2000m`), `Avisar ao chegar` & `Avisar ao sair` toggles, disabling creation cleanly at `20/20`.
    - OwnTracks setup panel with clear step-by-step instructions for **iPhone 17 Pro (App Store)** and **Samsung Galaxy S (Google Play + Bateria: Sem restrições)** + direct `.otrc` download button (`/api/location/owntracks-config`).
  - Full workspace + Docker production build verification (`nos-app:phase2-test`).

- [ ] **Step 1: Add `leaflet` and `@types/leaflet` to `apps/web/package.json` and install**

Run `npm install`.

- [ ] **Step 2: Write failing tests in `apps/web/src/pages/MapaPage.test.tsx` (Review Focus #5)**

Mock `leaflet` cleanly in the test file to verify:
- Loads `GET /api/location/overview` + `/api/avatars/profiles`, displays both partners' status/distance, renders `X / 20` places counter, and calls `map.remove()` cleanly on unmount!
- Toggles sharing pause (`PATCH /api/location/sharing`) and triggers partner refresh (`POST /api/location/request-refresh`).
- Creates a saved place (`POST /api/location/places`), disables add button when `places.length === 20`, and renders the iPhone 17 Pro + Galaxy S OwnTracks setup guide with `.otrc` download link.
- Suppresses empty state on initial fetch failure with retry button.

- [ ] **Step 3: Run web tests to verify they fail**

Run: `npm test --workspace=@nos/web`
Expected: FAIL because `MapaPage.tsx` does not exist.

- [ ] **Step 4: Implement `apps/web/src/pages/MapaPage.tsx`, update `PrivateShellPages.tsx` & `App.tsx`**

Import `leaflet/dist/leaflet.css` cleanly and ensure all text built inside `L.divIcon` is strictly HTML-escaped (or DOM-constructed via `document.createElement`!) so no saved-place name or display name can ever inject HTML!

- [ ] **Step 5: Run full workspace verification & Docker build check**

Run:
1. `npm test` (all 3 workspaces)
2. `npm run typecheck` (all 3 workspaces)
3. `npm run build` (all 3 workspaces)
4. `docker build -t nos-app:phase2-test .`
5. `docker run --rm nos-app:phase2-test node -e "import('@fastify/websocket').then(() => console.log('WS_OK'))"`

Expected: All tests pass, 0 TS errors, clean production build & PWA SW (`0` duplicate precache entries), Docker build succeeds with `WS_OK`.

- [ ] **Step 6: Commit**

```bash
git add apps/web package-lock.json
git commit -m "feat(web): build dark Leaflet live couple map, 20-place geofence manager, and OwnTracks setup"
```
