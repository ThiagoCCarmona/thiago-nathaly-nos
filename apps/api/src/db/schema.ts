import type {
  AccentColor,
  CounterMode,
  FrameConfig,
  PlaceColor,
  QuickNotificationIcon,
} from '@nos/shared';
import {
  type AnyPgColumn,
  boolean,
  date,
  doublePrecision,
  index,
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

/* -------------------------------------------------------------------------- */
/* Phase 2: Web Push, Saved Places, Live Location & Private Couple Chat       */
/* -------------------------------------------------------------------------- */

export interface LocationTransitionEntry {
  event: 'enter' | 'leave';
  at: string;
}

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull().unique(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    deviceLabel: text('device_label'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('push_subscriptions_user_id_idx').on(table.userId)],
);

export const quickNotifications = pgTable('quick_notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  icon: text('icon').$type<QuickNotificationIcon>().notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const notificationLogs = pgTable(
  'notification_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    senderId: uuid('sender_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    body: text('body').notNull(),
    category: text('category').notNull(),
    deepLink: text('deep_link').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('notification_logs_created_at_idx').on(table.createdAt)],
);

export const savedPlaces = pgTable('saved_places', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  radiusMeters: integer('radius_meters').notNull().default(150),
  notifyEnter: boolean('notify_enter').notNull().default(true),
  notifyExit: boolean('notify_exit').notNull().default(true),
  color: text('color').$type<PlaceColor>().notNull().default('pink'),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const locationStates = pgTable('location_states', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  accuracy: doublePrecision('accuracy'),
  battery: integer('battery'),
  recordedAt: timestamp('recorded_at', { withTimezone: true }),
  sharingPaused: boolean('sharing_paused').notNull().default(false),
  insidePlaceIdsJson: jsonb('inside_place_ids_json')
    .$type<string[]>()
    .notNull()
    .default([]),
  lastTransitionJson: jsonb('last_transition_json')
    .$type<Record<string, LocationTransitionEntry>>()
    .notNull()
    .default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const locationHistory = pgTable(
  'location_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    accuracy: doublePrecision('accuracy'),
    battery: integer('battery'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('location_history_user_recorded_idx').on(
      table.userId,
      table.recordedAt,
    ),
  ],
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull().default(''),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('chat_messages_created_at_idx').on(table.createdAt)],
);

export const chatMessageMedia = pgTable(
  'chat_message_media',
  {
    messageId: uuid('message_id')
      .notNull()
      .references(() => chatMessages.id, { onDelete: 'cascade' }),
    mediaId: uuid('media_id')
      .notNull()
      .references(() => mediaFiles.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.messageId, table.mediaId] })],
);
