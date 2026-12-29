import type {
  AccentColor,
  BudgetTier,
  CounterMode,
  FrameConfig,
  GoalCategory,
  GoalStatus,
  IdeaCategory,
  IdeaSource,
  IdeaStatus,
  PlaceColor,
  QuickNotificationIcon,
  SacCategory,
  SacSeverity,
  SacStatus,
  SacTriageTurn,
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
  unique,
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
  showInCalendar: boolean('show_in_calendar').notNull().default(true),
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

/* -------------------------------------------------------------------------- */
/* Phase 3: Ideas, SAC, Couple Calendar, Goals & Widget Tokens                */
/* -------------------------------------------------------------------------- */

export const ideas = pgTable(
  'ideas',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    category: text('category').$type<IdeaCategory>().notNull(),
    title: text('title').notNull(),
    notes: text('notes'),
    neighborhood: text('neighborhood'),
    budgetTier: text('budget_tier').$type<BudgetTier>(),
    tagsJson: jsonb('tags_json').$type<string[]>().notNull().default([]),
    url: text('url'),
    isSecret: boolean('is_secret').notNull().default(false),
    status: text('status').$type<IdeaStatus>().notNull().default('pending'),
    targetUserId: uuid('target_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    source: text('source').$type<IdeaSource>().notNull().default('manual'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('ideas_owner_user_id_idx').on(table.ownerUserId)],
);

export const sacTickets = pgTable(
  'sac_tickets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    protocolCode: text('protocol_code').notNull().unique(),
    complainantId: uuid('complainant_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    respondentId: uuid('respondent_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    category: text('category').$type<SacCategory>().notNull(),
    severity: text('severity').$type<SacSeverity>().notNull(),
    summary: text('summary').notNull(),
    details: text('details').notNull(),
    expectedResolution: text('expected_resolution').notNull(),
    incidentDate: date('incident_date', { mode: 'string' }),
    status: text('status').$type<SacStatus>().notNull().default('ABERTA'),
    rawTranscriptJson: jsonb('raw_transcript_json')
      .$type<SacTriageTurn[]>()
      .notNull()
      .default([]),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('sac_tickets_complainant_id_idx').on(table.complainantId),
    index('sac_tickets_respondent_id_idx').on(table.respondentId),
  ],
);

export const sacMessages = pgTable(
  'sac_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => sacTickets.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    aiAssisted: boolean('ai_assisted').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('sac_messages_ticket_id_idx').on(table.ticketId)],
);

export const sacStatusHistory = pgTable(
  'sac_status_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => sacTickets.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status').$type<SacStatus>(),
    toStatus: text('to_status').$type<SacStatus>().notNull(),
    changedByUserId: uuid('changed_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('sac_status_history_ticket_id_idx').on(table.ticketId)],
);

export const googleIntegrations = pgTable('google_integrations', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  encryptedRefreshToken: text('encrypted_refresh_token').notNull(),
  targetCalendarId: text('target_calendar_id').notNull().default('primary'),
  freebusyCalendarIdsJson: jsonb('freebusy_calendar_ids_json')
    .$type<string[]>()
    .notNull()
    .default(['primary']),
  shareEventTitles: boolean('share_event_titles').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const coupleEvents = pgTable(
  'couple_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: text('title').notNull(),
    description: text('description'),
    location: text('location'),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    allDay: boolean('all_day').notNull().default(false),
    linkedIdeaId: uuid('linked_idea_id').references(() => ideas.id, {
      onDelete: 'set null',
    }),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    googleEventIdThiago: text('google_event_id_thiago'),
    googleEventIdNathaly: text('google_event_id_nathaly'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('couple_events_starts_at_idx').on(table.startsAt)],
);

export const manualBusyDays = pgTable(
  'manual_busy_days',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique('manual_busy_days_user_date_unique').on(table.userId, table.date),
  ],
);

export const goals = pgTable('goals', {
  id: uuid('id').defaultRandom().primaryKey(),
  title: text('title').notNull(),
  description: text('description'),
  category: text('category').$type<GoalCategory>().notNull().default('outros'),
  targetDate: date('target_date', { mode: 'string' }),
  status: text('status').$type<GoalStatus>().notNull().default('EM_ANDAMENTO'),
  manualProgress: integer('manual_progress'),
  promotedTimelineItemId: uuid('promoted_timeline_item_id').references(
    () => timelineItems.id,
    { onDelete: 'set null' },
  ),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  createdByUserId: uuid('created_by_user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const goalSteps = pgTable(
  'goal_steps',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    goalId: uuid('goal_id')
      .notNull()
      .references(() => goals.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    done: boolean('done').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [index('goal_steps_goal_id_idx').on(table.goalId)],
);

export const widgetTokens = pgTable('widget_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});
