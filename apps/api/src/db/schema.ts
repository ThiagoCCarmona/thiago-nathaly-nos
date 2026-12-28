import {
  boolean,
  integer,
  pgTable,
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
  avatarMediaId: uuid('avatar_media_id'),
  activeFrameId: uuid('active_frame_id'),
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
