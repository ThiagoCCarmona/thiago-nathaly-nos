# DESIGN.md — Neon Suave (OLED iOS-Native)

> Single source of truth for visual craft, tokens, typography, brand mark, interaction standards, and anti-slop rules for **Nós (`nós+`)**.  
> Token source of truth in code: `NEON_SUAVE_TOKENS` in [`packages/shared/src/constants.ts`](./packages/shared/src/constants.ts).

## 1. Visual Direction

**Neon Suave (OLED iOS-Native)** pairs true-black OLED depth (`#050507`) with calm stepped charcoal surfaces (`#101015`, `#181822`) and three surgical neon accents that carry semantic meaning rather than decoration. Photography, dates, and conversations take center stage; chrome steps back.

## 2. Color Tokens (`NEON_SUAVE_TOKENS`)

Every UI color maps directly to `NEON_SUAVE_TOKENS` in `@nos/shared`:

| Token Key | CSS Variable | Value | Role |
| :--- | :--- | :--- | :--- |
| `canvas` | `--nos-canvas` | `#050507` | True-black OLED app background & icon backdrop |
| `surface` | `--nos-surface` | `#101015` | Primary cards, tab bar base, list containers |
| `elevated` | `--nos-elevated` | `#181822` | Modals, sheets, popovers, pressed/selected cards |
| `borderSubtle` | `--nos-border-subtle` | `rgba(255, 255, 255, 0.10)` | Hairline structural dividers & card borders |
| `pink` | `--nos-pink` | `#FF4D94` | Brand spark (`+`), primary fills, CTAs, likes, couple events |
| `pinkText` | `--nos-pink-text` | `#FF85B8` | Small pink labels, links, active tab text |
| `blue` | `--nos-blue` | `#38BDF8` | Calendar/map accents, filter fills, neutral info icons |
| `blueText` | `--nos-blue-text` | `#7DD3FC` | Small blue labels, secondary meta, schedule cues |
| `green` | `--nos-green` | `#34D399` | Common free days, "Em casa" status, completed/resolved fills |
| `greenText` | `--nos-green-text` | `#6EE7B7` | Small green status labels & badges |
| `inkPrimary` | `--nos-ink-primary` | `#FAFAFC` | Headings, body text, logo monogram |
| `inkSecondary` | `--nos-ink-secondary` | `#C4C6D0` | Secondary copy, timestamps, inactive icons/labels |

### Verified WCAG 2.1 Contrast Ratios

All foreground/background pairings were mathematically verified against WCAG 2.1 AA (`>= 4.5:1` for normal text, `>= 3.0:1` for large text/UI):

| Foreground | On `canvas` (`#050507`) | On `surface` (`#101015`) | On `elevated` (`#181822`) |
| :--- | :---: | :---: | :---: |
| `inkPrimary` (`#FAFAFC`) | `19.53:1` | `18.20:1` | `16.89:1` |
| `inkSecondary` (`#C4C6D0`) | `11.96:1` | `11.14:1` | `10.34:1` |
| `pink` (`#FF4D94`) | `6.54:1` | `6.09:1` | `5.65:1` |
| `pinkText` (`#FF85B8`) | `9.02:1` | `8.40:1` | `7.80:1` |
| `blue` (`#38BDF8`) | `9.51:1` | `8.86:1` | `8.22:1` |
| `blueText` (`#7DD3FC`) | `12.21:1` | `11.38:1` | `10.56:1` |
| `green` (`#34D399`) | `10.59:1` | `9.87:1` | `9.16:1` |
| `greenText` (`#6EE7B7`) | `13.36:1` | `12.45:1` | `11.55:1` |

> **Critical Ink Rule for Solid Accent Fills:** Never put white `#FAFAFC` text on solid `#FF4D94` (`2.99:1` FAIL), `#38BDF8` (`2.06:1` FAIL), or `#34D399` (`1.84:1` FAIL) buttons/badges. Always use dark `#050507` ink on solid neon fills:
> - `#050507` on `#FF4D94`: **`6.54:1`** (AA)
> - `#050507` on `#38BDF8`: **`9.51:1`** (AAA)
> - `#050507` on `#34D399`: **`10.59:1`** (AAA)

## 3. Semantic Color Usage Matrix

| Accent Family | Primary Meaning | Allowed Uses | Never Use For |
| :--- | :--- | :--- | :--- |
| **Pink** (`#FF4D94` / `#FF85B8`) | Brand, romance, connection | Logo `+` spark, primary CTA buttons, post likes, couple events on calendar, active tab highlight, romantic counters, "Saudade / Te amo" accents | Error alerts, map busy blocks, completed checklists |
| **Blue** (`#38BDF8` / `#7DD3FC`) | Structure, schedule, discovery | Calendar busy/info states, map controls & distance chrome, roulette/idea filter chips, neutral informational callouts, OwnTracks setup cues | Primary romantic CTAs, "Em casa" positive status |
| **Green** (`#34D399` / `#6EE7B7`) | Availability, presence, resolution | Common free days (full day = solid/strong emerald; couple window = soft translucent emerald), "Em casa" live presence, completed goals, `RESOLVIDA` SAC tickets | Likes, romantic CTAs, destructive warnings |

Prefer **one dominant accent per focal card or action cluster** so the screen stays calm and scannable. Reserve tinted translucent backgrounds (`10%–14%` opacity of the accent token) for soft status pills and calendar day fills.

## 4. Typography

- **Display / Brand / Counters:** `Space Grotesk` (weights `500`, `600`, `700`), tight tracking (`-0.02em` to `-0.03em`) on large headings and counter numerals.
- **UI / Body / Labels / Protocols:** `Inter` (weights `400`, `500`, `600`), fallback stack `system-ui, -apple-system, BlinkMacSystemFont, sans-serif`.
- **Mandatory `tabular-nums`:** Apply `font-variant-numeric: tabular-nums` to romantic counters, dates, times, distances, battery percentages, calendar grids, and SAC protocol codes (`SAC-2026-0001`).

### Type Scale

| Role | Family | Size | Line Height | Weight | Tracking | Notes |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| Counter / Hero | `Space Grotesk` | `40px–48px` | `1.05` | `700` | `-0.03em` | `tabular-nums` |
| Page Title (`H1`) | `Space Grotesk` | `28px` | `1.15` | `600` | `-0.02em` | One per view |
| Section Title (`H2`) | `Space Grotesk` | `22px` | `1.2` | `600` | `-0.015em` | — |
| Card Title (`H3`) | `Space Grotesk` | `18px` | `1.3` | `600` | `-0.01em` | — |
| Body / Inputs | `Inter` | `16px` | `1.5` | `400` | `0` | **Mandatory >= 16px on inputs** (prevents iOS Safari auto-zoom) |
| Secondary / List Meta | `Inter` | `14px` | `1.45` | `400–500` | `0` | Use `inkSecondary` |
| Caption / Timestamp | `Inter` | `12px` | `1.35` | `500` | `0.01em` | Use `*Text` tokens for accents |
| Micro / Tab Label | `Inter` | `11px` | `1.2` | `500` | `0.01em` | **Strict floor: never render text below `11px`** |

## 5. Layout, Elevation, Radii & Spacing

- **Spacing unit:** `4px` base grid (`4, 8, 12, 16, 20, 24, 32, 48px`). Default mobile horizontal page gutter: `16px`. Comfortable card inner padding: `16px–20px`.
- **Elevation via surface stepping + hairline borders:** Avoid murky drop shadows on OLED black. Separate layers with `#050507` → `#101015` → `#181822` and `1px solid rgba(255, 255, 255, 0.10)`. Use subtle focus/active rings (`2px solid #FF4D94` offset `2px` or token match).
- **Border Radii:** Cards `18px–20px`, sheets/modals `24px`, inputs/buttons `12px–14px`, chips/badges/FABs `9999px` (pill), brand icon squircle matching iOS continuous curvature (`rx="112"` on `512×512`).
- **Navigation Shell:**
  - **Mobile (`< 768px`):** Sticky 5-tab bottom navigation bar (**Início**, **Nós**, **Chat**, **Mapa**, **Hub**).
  - **Desktop (`>= 768px`):** Persistent left navigation rail with centered content container (`max-width: 720px` for feed/timeline/chat, wider split view for map and calendar).

## 6. Touch Targets & Safe-Area Inset Rules

- **Minimum tap target:** `44px × 44px` on every interactive button, tab item, icon button, like trigger, checkbox wrapper, and calendar day tap zone (visual icon may be `20px–24px` inside a `44px` hit box).
- **Viewport declaration:** `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />`.
- **Dynamic viewport height:** Use `100dvh` (not `100vh`) for full-screen chat, map, and modal layouts so iOS keyboard appearance never clips composers.
- **Safe-area insets:**
  - Top headers/bars: `padding-top: max(12px, env(safe-area-inset-top));`
  - Bottom tab bar / fixed chat composer / bottom sheet footers: `padding-bottom: max(12px, env(safe-area-inset-bottom));`
  - Horizontal fixed elements (landscape / edge sheets): `padding-left: max(16px, env(safe-area-inset-left)); padding-right: max(16px, env(safe-area-inset-right));`
  - Scroll containers add matching bottom clearance so the last card never hides behind the bottom tab bar.

## 7. Motion & Reduced-Motion Rules

- **Intentional, quiet motion:** Ease-out iOS curve `cubic-bezier(0.22, 1, 0.36, 1)`. Quick micro-interactions `120ms–200ms`; sheet/modal transitions `220ms–280ms`.
- **Purposeful celebration only:** Heart-like spring feedback and roulette draw animation are allowed. Avoid ambient looping pulses, floating badges, or distracting parallax wallpapers.
- **Mandatory reduced motion:**
  ```css
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
      scroll-behavior: auto !important;
    }
  }
  ```

## 8. Brand Mark (`nós+`) & PWA Icon Set

- **Master artwork:** [`apps/web/public/logo.svg`](./apps/web/public/logo.svg) — zero raster dependencies, pure geometric vector on a `512×512` grid.
- **Construction:**
  - Squircle OLED backdrop (`#050507`, `rx="112"` on `512×512`) so standalone/browser contexts get crisp iOS framing while maskable/opaque contexts blend seamlessly with zero visible inner box border.
  - Bespoke geometric lowercase **`n`** (`#FAFAFC`, uniform `50px` stroke weight, flat architectural baseline terminals, clean circular inner arch with `98px` counter cavity) nodding to *"nós"* (both *us* and *knots*).
  - Crisp superscript **`+`** spark (`#FF4D94`, `90×36` rounded-pill bars) separated by a `36px` optical gap (`> 1px` at `16×16` favicon) representing Thiago **+** Nathaly.
  - Mathematically centered bounds with optical balance and tested legibility from `512px` splash down to `16×16` favicon.
- **Generated Icon Set** (`node apps/web/scripts/generate-icons.mjs`):

| File | Dimensions | Purpose & Treatment |
| :--- | :---: | :--- |
| `apps/web/public/icons/apple-touch-icon-180.png` | `180×180` | iPhone 17 Pro Home Screen icon; opaque `#050507` flattened background |
| `apps/web/public/icons/icon-192.png` | `192×192` | PWA manifest standard icon |
| `apps/web/public/icons/icon-512.png` | `512×512` | PWA manifest splash / install icon |
| `apps/web/public/icons/icon-maskable-512.png` | `512×512` | Android adaptive maskable icon (Galaxy S / PWAPK); logo inset to **72%** centered on solid `#050507` safe zone |

## 9. Anti-AI-Slop & Restraint Rules

- **No generic purple/indigo/teal gradients** anywhere in backgrounds, buttons, headers, or cards.
- **No glassmorphism overload:** Cards, lists, and forms stay solid `#101015` / `#181822` with crisp `1px` borders. Limit subtle `backdrop-filter: blur(16px)` strictly to sticky translucent nav bars over scrolling content.
- **No emojis as UI icons:** Use geometric SVGs or `lucide-react` with consistent stroke width (`1.75`–`2`). (User-authored content such as quick-notification message text may contain hearts/text chosen by the couple, never hard-coded UI chrome.)
- **No decorative glow soup:** Keep neon shadows subtle or absent on everyday surfaces; focus rings and the active `<FramedAvatar />` studio are the only places soft glow belongs.
- **No fabricated metrics or lorem ipsum:** Empty, loading, and error states are thoughtfully designed in natural pt-BR with clear next actions.
- **Privacy reflected in chrome:** Public showcase `/` uses clean initials/names and the dedicated couple cover photo — never `<FramedAvatar />`, never private status pills.

## 10. Core Component Guidelines

- **Buttons:** Primary uses solid `#FF4D94` fill with `#050507` semibold text; secondary uses `#181822` with `borderSubtle` and `#FAFAFC` text; ghost uses transparent fill with `inkSecondary`/`*Text`. Disabled state reduces opacity to `0.45` with `cursor: not-allowed`.
- **Cards:** Solid `#101015`, `border: 1px solid rgba(255, 255, 255, 0.10)`, `border-radius: 18px`, clean hairline separation inside dense lists rather than nested card-inside-card boxes.
- **FramedAvatar (`<FramedAvatar />`):** Authenticated-only component rendering user photo + active Neon Suave preset or custom frame (border/gradient/double/dashed/glow/PNG overlay + optional <= 6-char badge) on Feed, Chat, SAC, Header, and Live Map pins.
- **Calendar Day Cells:** Pink dot/ring = couple event; strong `#34D399` indicator = full day free in common; soft emerald tint = couple window free; muted `#38BDF8`/neutral = busy. Tap cell (`>= 44×44px`) to inspect common free windows.
- **SAC Protocol Cards:** Monospace/tabular `SAC-AAAA-NNNN` header chip, crisp status badge (`ABERTA` blue, `RESPONDIDA` pink/neutral, `AINDA_PRECISA_MELHORAR` pink/warn, `RESOLVIDA` green, `CANCELADA` muted), structured formal summary table without decorative clutter.
