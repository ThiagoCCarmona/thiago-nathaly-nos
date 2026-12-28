# PRODUCT.md — Nós (`nós+`)

> Private couple app & romantic public showcase for **Thiago** and **Nathaly**, hosted at `https://nos.tccodes.com.br`.

## 1. Identity & Purpose

**Nós** (`nós+`) brings together two complementary experiences on a single origin (`nos.tccodes.com.br`):

1. **Public Romantic Showcase (`/`)** — A calm, curated gallery open to anyone with the link. Shows only explicitly public content (`is_public = true`): a dedicated public couple cover photo, public romantic counters, public feed posts (with anonymous likes), and public timeline milestones.
2. **Private Couple App (Authenticated)** — An intimate, fast, iOS-native daily companion exclusively for Thiago and Nathaly (no public signup, no email password recovery; server-only CLI reset).

## 2. Audience

| Audience | Access | Needs |
| :--- | :--- | :--- |
| **Nathaly** | Authenticated (`nathaly`) | Primary mobile user on **iPhone 17 Pro** (OLED fullscreen PWA + Web Push + OwnTracks HTTP GPS). Fast one-handed daily check-ins, memories, chat, map, ideas, SAC, agenda, goals. |
| **Thiago** | Authenticated (`thiago`) | Primary mobile user on **Samsung Galaxy S** (PWA / PWAPK TWA + Web Push + OwnTracks HTTP GPS) and desktop web. Same full capabilities plus VPS/deploy ownership. |
| **Public Visitors** | Unauthenticated (`/`) | Friends, family, or anyone opening a shared WhatsApp link (rich OpenGraph preview). Reads public posts, timeline milestones, and counters; can like public posts without creating an account. |

## 3. Surface Modes

| Surface | Route Scope | Mode | Design Intent |
| :--- | :--- | :--- | :--- |
| **Public Showcase** | `/` (unauthenticated) | **Experience** | Editorial, unhurried, quiet romance. Dedicated couple cover photo, bold display counters, switchable **Posts** / **Linha do Tempo** tabs, discreet **Entrar** control. Initials/names only — never private avatars. |
| **Private Couple App** | Authenticated workspace | **Operate** | Crisp, responsive, thumb-friendly daily utility. 5-tab mobile bottom bar (**Início**, **Nós**, **Chat**, **Mapa**, **Hub**) and desktop left rail. Immediate feedback, clear status colors, zero clutter. |

## 4. Tone & Voice

- **Default (all screens, pt-BR):** Minimalist, warm, intimate, and understated. Short natural copy — never generic SaaS jargon, never saccharine clichés, never placeholder filler text.
- **Exception — SAC do Casal:** Deliberate deadpan **formal corporate ombudsman ("ouvidoria séria pelo meme")** voice exclusively inside the SAC module: formal triage bot, numbered protocols (`SAC-AAAA-NNNN`), severity classification, **Pontos de Melhoria**, and formal status transitions. AI-assisted reply drafts offer selectable tones (*Formal pelo meme*, *Carinhosa e sincera*, *Pedido de desculpas + plano prático*).

## 5. Platform Targets

### Primary Mobile Targets
- **iPhone 17 Pro (iOS 16.4+):** Standalone Home Screen PWA (`display: standalone`, `viewport-fit=cover`, full `env(safe-area-inset-*)` clearance for Dynamic Island and Home Indicator, `apple-touch-icon-180.png`, guided install prompt when not in standalone mode, native Web Push via VAPID) paired with **OwnTracks** HTTP in `Significant` + native CoreLocation regions mode (up to 20 saved places).
- **Samsung Galaxy S (Android):** Same PWA installable via Chrome/Samsung Internet or wrapped as **PWAPK / TWA** (complete Web Manifest, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` with 72% centered safe zone, optional `/.well-known/assetlinks.json`) paired with **OwnTracks** HTTP in `Significant` + native Android geofencing mode (battery optimization set to Unrestricted).

### Secondary Target
- **Desktop Web:** Clean centered reading width or split view with persistent left navigation rail replacing the bottom tab bar.

## 6. Core Modules & Privacy Boundaries

Strict data isolation across four visibility tiers:

1. **Public (`is_public = true`):** Dedicated public cover photo (`couple_settings`), public counters, public feed posts (+ anonymous `visitor_id` deduplicated likes), and public timeline items.
2. **Couple-Private (authenticated only):** Private feed posts, private timeline items, `<FramedAvatar />` photos and custom PNG frame overlays, quick & custom Web Push notifications, live OwnTracks map & saved places (7-day location history), 1:1 WebSocket chat & shared media gallery, shared Dates/Food ideas, partner wish lists, couple calendar & Google Calendar `freeBusy` (never exposing external event titles), goals, and SAC protocols/messages.
3. **Owner-Secret (strictly `owner_user_id = req.user.id`):** **Modo Secreto** gift ideas — never returned to or queried by the partner, and never fed into Gemini prompts for the partner.
4. **Server-Only Credentials & Ops:** Passwords (`crypto.scrypt`), 30-day PostgreSQL sessions (`HttpOnly`, `Secure`, `SameSite=Lax`), AES-256-GCM encrypted Google refresh tokens, individual OwnTracks tokens, VAPID keys, and password reset exclusively via VPS CLI (`npm run reset-password`).

All uploaded photos are re-encoded via `sharp` to WebP with **automatic EXIF/GPS metadata stripping** and served through authenticated/visibility-checked routes rather than a raw public uploads folder.

## 7. Explicit Non-Goals & Anti-Goals

### Non-Goals (v1)
- Multi-couple support, public signup, or email password reset.
- Public comments or guestbook on `/`.
- Native iOS App Store binary / WidgetKit (v1 prepares `GET /api/widget/summary` for future Scriptable/native widgets).
- Unofficial Apple Find My scraping.
- End-to-end encryption (E2EE) in chat (relies on HTTPS + self-hosted VPS trust model).

### Anti-Goals (Failure Modes)
- Looking like a generic AI-generated admin dashboard instead of an authored, iOS-native couple app.
- Leaking private photos, avatars, GPS coordinates, SAC tickets, or **secret gift ideas** to unauthenticated visitors or the wrong partner.
- Sending false arrival/departure push spam from GPS drift (prevented via accuracy gate, exit hysteresis, cooldown, and native transition deduplication).
- Failing silently in iOS Safari when PWA install or Web Push permissions are missing.

## 8. Design System Reference

Visual language, exact color tokens (`NEON_SUAVE_TOKENS` from `packages/shared/src/constants.ts`), typography, spacing, safe-area rules, motion, and brand mark geometry are defined in [DESIGN.md](./DESIGN.md).
