import type { AccentColor, CounterMode, FrameConfig } from '@nos/shared';
import {
  type AnyPgColumn,
  boolean,
  date,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export type MediaVisibilityScope =
  | 'public_cover'
  | 'post'
  | 'timeline'
  | 'private_avatar'
  | 'private_frame'
  | 'private_chat';

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  username: text('username').notNull().unique(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  avatarMediaId: uuid('avatar_media_id').references(
    (): AnyPgColumn => mediaFiles.id,
    { onDelete: 'set null' },
  ),
  activeFrameId: uuid('active_frame_id').references(
    (): AnyPgColumn => avatarFrames.id,
    { onDelete: 'set null' },
  ),
  owntracksTokenHash: text('owntracks_token_hash'),
  pendingWaypointsSync: boolean('pending_waypoints_sync')
    .notNull()
    .default(false),
  pendingLocationRequest: boolean('pending_location_request')
    .notNull()
    .default(false),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const sessions = pgTable('sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const mediaFiles = pgTable('media_files', {
  id: uuid('id').defaultRandom().primaryKey(),
  storagePath: text('storage_path').notNull(),
  mimeType: text('mime_type').notNull(),
  width: integer('width'),
  height: integer('height'),
  sizeBytes: integer('size_bytes').notNull(),
  ownerUserId: uuid('owner_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  visibilityScope: text('visibility_scope')
    .$type<MediaVisibilityScope>()
    .notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const coupleSettings = pgTable('couple_settings', {
  id: integer('id').primaryKey().default(1),
  publicCoverMediaId: uuid('public_cover_media_id').references(
    () => mediaFiles.id,
    { onDelete: 'set null' },
  ),
  publicSubtitle: text('public_subtitle'),
  regionCity: text('region_city'),
  weekdayFreeStart: text('weekday_free_start').notNull().default('18:00'),
  weekdayFreeEnd: text('weekday_free_end').notNull().default('23:00'),
  weekendFreeStart: text('weekend_free_start').notNull().default('09:00'),
  weekendFreeEnd: text('weekend_free_end').notNull().default('23:00'),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const avatarFrames = pgTable('avatar_frames', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  isPreset: boolean('is_preset').notNull().default(false),
  configJson: jsonb('config_json').$type<FrameConfig>().notNull(),
  overlayMediaId: uuid('overlay_media_id').references(
    (): AnyPgColumn => mediaFiles.id,
    { onDelete: 'set null' },
  ),
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const counters = pgTable('counters', {
  id: uuid('id').defaultRandom().primaryKey(),
  title: text('title').notNull(),
  mode: text('mode').$type<CounterMode>().notNull(),
  referenceDate: date('reference_date', { mode: 'string' }).notNull(),
  accentColor: text('accent_color')
    .$type<AccentColor>()
    .notNull()
    .default('pink'),
  isPublic: boolean('is_public').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const posts = pgTable('posts', {
  id: uuid('id').defaultRandom().primaryKey(),
  authorId: uuid('author_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  content: text('content').notNull(),
  isPublic: boolean('is_public').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const postMedia = pgTable(
  'post_media',
  {
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    mediaId: uuid('media_id')
      .notNull()
      .references(() => mediaFiles.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.postId, table.mediaId] })],
);

export const postLikes = pgTable(
  'post_likes',
  {
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    voterKey: text('voter_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.postId, table.voterKey] })],
);

export const timelineItems = pgTable('timeline_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  authorId: uuid('author_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description'),
  eventDate: date('event_date', { mode: 'string' }).notNull(),
  locationName: text('location_name'),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  isPublic: boolean('is_public').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const timelineMedia = pgTable(
  'timeline_media',
  {
    timelineItemId: uuid('timeline_item_id')
      .notNull()
      .references(() => timelineItems.id, { onDelete: 'cascade' }),
    mediaId: uuid('media_id')
      .notNull()
      .references(() => mediaFiles.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.timelineItemId, table.mediaId] })],
);
