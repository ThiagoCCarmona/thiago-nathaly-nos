import { z } from 'zod';
import { usernameSchema } from './auth.js';
import { NEON_SUAVE_TOKENS } from './constants.js';

const MS_PER_DAY = 86_400_000;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

function parseIsoCalendarDateUtcMs(dateStr: string): number {
  const match = ISO_DATE_RE.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid ISO calendar date "${dateStr}": expected YYYY-MM-DD`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const parsed = new Date(utcMs);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date "${dateStr}"`);
  }
  return utcMs;
}

function isValidIsoCalendarDate(dateStr: string): boolean {
  try {
    parseIsoCalendarDateUtcMs(dateStr);
    return true;
  } catch {
    return false;
  }
}

export const isoDateSchema = z
  .string()
  .regex(ISO_DATE_RE, 'Data deve estar no formato YYYY-MM-DD')
  .refine(isValidIsoCalendarDate, 'Data de calendário inválida');

const hexColorSchema = z
  .string()
  .regex(HEX_COLOR_RE, 'Cor hex deve estar no formato #RRGGBB');

/* -------------------------------------------------------------------------- */
/* Counters                                                                   */
/* -------------------------------------------------------------------------- */

export const counterModeSchema = z.enum(['count_up', 'since_reset', 'countdown']);
export type CounterMode = z.infer<typeof counterModeSchema>;

export const accentColorSchema = z.enum(['pink', 'blue', 'green']);
export type AccentColor = z.infer<typeof accentColorSchema>;

export const createCounterSchema = z.object({
  title: z.string().trim().min(1).max(80),
  mode: counterModeSchema,
  referenceDate: isoDateSchema,
  accentColor: accentColorSchema.default('pink'),
  isPublic: z.boolean().default(true),
  showInCalendar: z.boolean().default(true),
  sortOrder: z.number().int().min(0).default(0),
});
export type CreateCounterInput = z.infer<typeof createCounterSchema>;

export const updateCounterSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  mode: counterModeSchema.optional(),
  referenceDate: isoDateSchema.optional(),
  accentColor: accentColorSchema.optional(),
  isPublic: z.boolean().optional(),
  showInCalendar: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});
export type UpdateCounterInput = z.infer<typeof updateCounterSchema>;

export const counterDtoSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  mode: counterModeSchema,
  referenceDate: isoDateSchema,
  accentColor: accentColorSchema,
  isPublic: z.boolean(),
  showInCalendar: z.boolean().default(true),
  sortOrder: z.number().int(),
  days: z.number().int().nonnegative(),
  updatedAt: z.string(),
});
export type CounterDto = z.infer<typeof counterDtoSchema>;

/**
 * Computes non-negative whole calendar days in UTC for a romantic counter.
 * - `count_up` & `since_reset`: elapsed days from `referenceDateIso` to `now` (clamped >= 0).
 * - `countdown`: remaining days from `now` until `referenceDateIso` (clamped >= 0).
 */
export function computeCounterDays(
  mode: CounterMode,
  referenceDateIso: string,
  now: Date = new Date(),
): number {
  const refUtcMs = parseIsoCalendarDateUtcMs(referenceDateIso);
  const todayUtcMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const diffDays = Math.round((todayUtcMs - refUtcMs) / MS_PER_DAY);

  if (mode === 'countdown') {
    return Math.max(0, -diffDays);
  }
  return Math.max(0, diffDays);
}

/* -------------------------------------------------------------------------- */
/* Avatar Frames & Partner Profiles                                           */
/* -------------------------------------------------------------------------- */

export const frameBorderStyleSchema = z.enum([
  'solid',
  'gradient',
  'double',
  'dashed',
  'glow',
]);
export type FrameBorderStyle = z.infer<typeof frameBorderStyleSchema>;

export const frameConfigSchema = z.object({
  borderStyle: frameBorderStyleSchema,
  primaryColor: hexColorSchema,
  secondaryColor: hexColorSchema.nullable().optional(),
  thickness: z.number().int().min(2).max(8).default(3),
  badgeText: z.string().trim().max(6).nullable().optional(),
  badgeBgColor: hexColorSchema.nullable().optional(),
  badgeTextColor: hexColorSchema.nullable().optional(),
  glowIntensity: z.number().int().min(0).max(24).optional(),
  overlayScale: z.number().min(0.25).max(1.8).optional(),
  overlayOffsetX: z.number().min(-60).max(60).optional(),
  overlayOffsetY: z.number().min(-60).max(60).optional(),
});
export type FrameConfig = z.infer<typeof frameConfigSchema>;

export const createAvatarFrameSchema = z.object({
  name: z.string().trim().min(1).max(60),
  config: frameConfigSchema,
  overlayMediaId: z.string().min(1).nullable().optional(),
});
export type CreateAvatarFrameInput = z.infer<typeof createAvatarFrameSchema>;

export const updateAvatarFrameSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  config: frameConfigSchema.optional(),
  overlayMediaId: z.string().min(1).nullable().optional(),
});
export type UpdateAvatarFrameInput = z.infer<typeof updateAvatarFrameSchema>;

export const avatarFrameDtoSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  isPreset: z.boolean(),
  config: frameConfigSchema,
  overlayMediaId: z.string().nullable(),
  overlayUrl: z.string().nullable(),
  createdAt: z.string(),
});
export type AvatarFrameDto = z.infer<typeof avatarFrameDtoSchema>;

export const updatePartnerAvatarSchema = z.object({
  avatarMediaId: z.string().min(1).nullable().optional(),
  activeFrameId: z.string().min(1).nullable().optional(),
});
export type UpdatePartnerAvatarInput = z.infer<typeof updatePartnerAvatarSchema>;

export const partnerAvatarProfileSchema = z.object({
  username: usernameSchema,
  displayName: z.string(),
  avatarMediaId: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  activeFrame: avatarFrameDtoSchema.nullable(),
});
export type PartnerAvatarProfile = z.infer<typeof partnerAvatarProfileSchema>;

export interface PresetAvatarFrame {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly config: FrameConfig;
}

/**
 * Six deterministic Neon Suave built-in avatar frame presets.
 * Fixed RFC-4122 UUIDs ensure PostgreSQL uuid PK compatibility and idempotent seeding.
 */
export const PRESET_AVATAR_FRAMES: readonly PresetAvatarFrame[] = [
  {
    id: '00000000-0000-4000-a000-000000000001',
    slug: 'neon-rosa',
    name: 'Neon Rosa',
    config: {
      borderStyle: 'glow',
      primaryColor: NEON_SUAVE_TOKENS.pink,
      secondaryColor: NEON_SUAVE_TOKENS.pinkText,
      thickness: 3,
      glowIntensity: 12,
    },
  },
  {
    id: '00000000-0000-4000-a000-000000000002',
    slug: 'azul-eletrico',
    name: 'Azul Elétrico',
    config: {
      borderStyle: 'glow',
      primaryColor: NEON_SUAVE_TOKENS.blue,
      secondaryColor: NEON_SUAVE_TOKENS.blueText,
      thickness: 3,
      glowIntensity: 12,
    },
  },
  {
    id: '00000000-0000-4000-a000-000000000003',
    slug: 'aurora-nos',
    name: 'Aurora Nós',
    config: {
      borderStyle: 'gradient',
      primaryColor: NEON_SUAVE_TOKENS.pink,
      secondaryColor: NEON_SUAVE_TOKENS.blue,
      thickness: 4,
      badgeText: 'NÓS',
      badgeBgColor: NEON_SUAVE_TOKENS.pink,
      badgeTextColor: NEON_SUAVE_TOKENS.canvas,
    },
  },
  {
    id: '00000000-0000-4000-a000-000000000004',
    slug: 'esmeralda-suave',
    name: 'Esmeralda Suave',
    config: {
      borderStyle: 'double',
      primaryColor: NEON_SUAVE_TOKENS.green,
      secondaryColor: NEON_SUAVE_TOKENS.greenText,
      thickness: 3,
    },
  },
  {
    id: '00000000-0000-4000-a000-000000000005',
    slug: 'minimal-oled',
    name: 'Minimal OLED',
    config: {
      borderStyle: 'solid',
      primaryColor: NEON_SUAVE_TOKENS.inkPrimary,
      secondaryColor: NEON_SUAVE_TOKENS.canvas,
      thickness: 2,
    },
  },
  {
    id: '00000000-0000-4000-a000-000000000006',
    slug: 'pulso-tracejado',
    name: 'Pulso Tracejado',
    config: {
      borderStyle: 'dashed',
      primaryColor: NEON_SUAVE_TOKENS.pink,
      secondaryColor: NEON_SUAVE_TOKENS.green,
      thickness: 3,
      badgeText: 'T+N',
      badgeBgColor: NEON_SUAVE_TOKENS.canvas,
      badgeTextColor: NEON_SUAVE_TOKENS.inkPrimary,
    },
  },
] as const;

/* -------------------------------------------------------------------------- */
/* Media, Posts & Timeline                                                    */
/* -------------------------------------------------------------------------- */

export const mediaAttachmentSchema = z.object({
  id: z.string().min(1),
  url: z.string().min(1),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
});
export type MediaAttachment = z.infer<typeof mediaAttachmentSchema>;

export const postAuthorSchema = z.object({
  id: z.string().min(1),
  username: usernameSchema,
  displayName: z.string().min(1),
});
export type PostAuthor = z.infer<typeof postAuthorSchema>;

export const createPostSchema = z
  .object({
    content: z.string().trim().max(2000).default(''),
    mediaIds: z.array(z.string().min(1)).max(10).default([]),
    isPublic: z.boolean().default(false),
  })
  .refine((data) => data.content.length > 0 || data.mediaIds.length > 0, {
    message: 'Post precisa de texto ou pelo menos uma mídia',
  });
export type CreatePostInput = z.infer<typeof createPostSchema>;

export const updatePostSchema = z.object({
  content: z.string().trim().max(2000).optional(),
  mediaIds: z.array(z.string().min(1)).max(10).optional(),
  isPublic: z.boolean().optional(),
});
export type UpdatePostInput = z.infer<typeof updatePostSchema>;

export const postDtoSchema = z.object({
  id: z.string().min(1),
  author: postAuthorSchema,
  content: z.string(),
  media: z.array(mediaAttachmentSchema),
  isPublic: z.boolean(),
  likeCount: z.number().int().nonnegative(),
  likedByMe: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PostDto = z.infer<typeof postDtoSchema>;

/**
 * Strictly public post DTO: never carries private avatarUrl, avatarMediaId, activeFrame, or username.
 */
export const publicPostDtoSchema = z
  .object({
    id: z.string().min(1),
    authorDisplayName: z.string(),
    content: z.string(),
    media: z.array(mediaAttachmentSchema),
    likeCount: z.number().int().nonnegative(),
    likedByMe: z.boolean(),
    createdAt: z.string(),
  })
  .strict();
export type PublicPostDto = z.infer<typeof publicPostDtoSchema>;

export const postLikeResponseSchema = z.object({
  liked: z.boolean(),
  likeCount: z.number().int().nonnegative(),
});
export type PostLikeResponse = z.infer<typeof postLikeResponseSchema>;

export const createTimelineItemSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).nullable().optional(),
  eventDate: isoDateSchema,
  locationName: z.string().trim().max(120).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  mediaIds: z.array(z.string().min(1)).max(10).default([]),
  isPublic: z.boolean().default(false),
});
export type CreateTimelineItemInput = z.infer<typeof createTimelineItemSchema>;

export const updateTimelineItemSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  eventDate: isoDateSchema.optional(),
  locationName: z.string().trim().max(120).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  mediaIds: z.array(z.string().min(1)).max(10).optional(),
  isPublic: z.boolean().optional(),
});
export type UpdateTimelineItemInput = z.infer<typeof updateTimelineItemSchema>;

export const timelineItemDtoSchema = z.object({
  id: z.string().min(1),
  author: postAuthorSchema,
  title: z.string(),
  description: z.string().nullable(),
  eventDate: isoDateSchema,
  locationName: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  media: z.array(mediaAttachmentSchema),
  isPublic: z.boolean(),
  createdAt: z.string(),
});
export type TimelineItemDto = z.infer<typeof timelineItemDtoSchema>;

/**
 * Strictly public timeline item DTO: never carries private avatar fields or username.
 */
export const publicTimelineItemDtoSchema = z
  .object({
    id: z.string().min(1),
    authorDisplayName: z.string(),
    title: z.string(),
    description: z.string().nullable(),
    eventDate: isoDateSchema,
    locationName: z.string().nullable(),
    lat: z.number().nullable(),
    lng: z.number().nullable(),
    media: z.array(mediaAttachmentSchema),
    createdAt: z.string(),
  })
  .strict();
export type PublicTimelineItemDto = z.infer<typeof publicTimelineItemDtoSchema>;

/* -------------------------------------------------------------------------- */
/* Couple Settings & Public Showcase                                          */
/* -------------------------------------------------------------------------- */

export const updateCoupleSettingsSchema = z.object({
  publicCoverMediaId: z.string().min(1).nullable().optional(),
  publicSubtitle: z.string().trim().max(160).nullable().optional(),
  regionCity: z.string().trim().max(100).nullable().optional(),
});
export type UpdateCoupleSettingsInput = z.infer<typeof updateCoupleSettingsSchema>;

export const coupleSettingsDtoSchema = z.object({
  publicCoverMediaId: z.string().nullable(),
  publicCoverUrl: z.string().nullable(),
  publicSubtitle: z.string().nullable(),
  regionCity: z.string().nullable(),
});
export type CoupleSettingsDto = z.infer<typeof coupleSettingsDtoSchema>;

export const publicShowcaseDtoSchema = z
  .object({
    publicCoverUrl: z.string().nullable(),
    publicSubtitle: z.string().nullable(),
    counters: z.array(counterDtoSchema),
    posts: z.array(publicPostDtoSchema),
    timeline: z.array(publicTimelineItemDtoSchema),
  })
  .strict();
export type PublicShowcaseDto = z.infer<typeof publicShowcaseDtoSchema>;
