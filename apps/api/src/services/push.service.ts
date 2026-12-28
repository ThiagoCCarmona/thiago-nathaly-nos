import { randomUUID } from 'node:crypto';
import {
  COUPLE_USERNAMES,
  DEFAULT_QUICK_NOTIFICATIONS,
  usernameSchema,
  type CoupleUsername,
  type CreateQuickNotificationInput,
  type NotificationLogDto,
  type PushSubscriptionInput,
  type QuickNotificationDto,
  type QuickNotificationIcon,
  type SendCustomNotificationInput,
  type UpdateQuickNotificationInput,
} from '@nos/shared';
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import webpush, { type RequestOptions } from 'web-push';
import type { AppEnv } from '../config/env.js';
import type { AppDatabase } from '../db/client.js';
import {
  notificationLogs,
  pushSubscriptions,
  quickNotifications,
  users,
} from '../db/schema.js';
import { isUuid } from './media.service.js';
import type { RealtimeHub } from './realtime.hub.js';

const DEFAULT_NOTIFICATIONS_DEEP_LINK = '/app/hub/notificacoes';
const DEFAULT_HISTORY_LIMIT = 50;
const MAX_HISTORY_LIMIT = 100;
const WEB_PUSH_TIMEOUT_MS = 10_000;

export class PushNotFoundError extends Error {
  readonly statusCode: 404;

  constructor(message: string) {
    super(message);
    this.name = 'PushNotFoundError';
    this.statusCode = 404;
  }
}

export interface PushSubscriptionRecord {
  id: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  deviceLabel: string | null;
  createdAt: Date;
}

export interface QuickNotificationRecord {
  id: string;
  title: string;
  body: string;
  icon: QuickNotificationIcon;
  sortOrder: number;
  createdAt: Date;
}

export interface PartnerUserSummary {
  id: string;
  username: CoupleUsername;
  displayName: string;
}

export interface CreateNotificationLogInput {
  senderId: string | null;
  recipientId: string;
  title: string;
  body: string;
  category: string;
  deepLink: string;
}

export interface PushRepository {
  seedDefaultPresets(presets: readonly QuickNotificationDto[]): Promise<void>;
  upsertSubscription(
    userId: string,
    input: PushSubscriptionInput,
  ): Promise<void>;
  removeSubscription(userId: string, endpoint: string): Promise<void>;
  deleteSubscriptionByEndpoint(endpoint: string): Promise<void>;
  listSubscriptionsForUser(userId: string): Promise<PushSubscriptionRecord[]>;
  listPresets(): Promise<QuickNotificationRecord[]>;
  findPresetById(id: string): Promise<QuickNotificationRecord | null>;
  createPreset(
    input: CreateQuickNotificationInput,
  ): Promise<QuickNotificationRecord>;
  updatePreset(
    id: string,
    input: UpdateQuickNotificationInput,
  ): Promise<QuickNotificationRecord | null>;
  deletePreset(id: string): Promise<boolean>;
  createNotificationLog(
    input: CreateNotificationLogInput,
  ): Promise<NotificationLogDto>;
  listNotificationLogs(limit: number): Promise<NotificationLogDto[]>;
  findOtherPartner(senderId: string): Promise<PartnerUserSummary | null>;
}

export interface WebPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export type WebPushSendFn = (
  subscription: WebPushSubscription,
  payload: string,
  options?: RequestOptions,
) => Promise<unknown>;

export interface PushLogger {
  info(message: string): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error?(message: string, meta?: Record<string, unknown>): void;
}

export interface PushServiceOptions {
  env: Pick<
    AppEnv,
    'NODE_ENV' | 'VAPID_PUBLIC_KEY' | 'VAPID_PRIVATE_KEY' | 'VAPID_SUBJECT'
  >;
  realtimeHub?: RealtimeHub;
  sendWebPush?: WebPushSendFn;
  logger?: PushLogger;
}

export interface NotifyPartnerInput {
  senderId: string | null;
  recipientId: string;
  title: string;
  body: string;
  category: string;
  deepLink: string;
}

export interface PushService {
  seedDefaultPresets(): Promise<void>;
  getVapidPublicKey(): string | null;
  upsertSubscription(
    userId: string,
    input: PushSubscriptionInput,
  ): Promise<void>;
  removeSubscription(userId: string, endpoint: string): Promise<void>;
  listPresets(): Promise<QuickNotificationDto[]>;
  createPreset(
    input: CreateQuickNotificationInput,
  ): Promise<QuickNotificationDto>;
  updatePreset(
    id: string,
    input: UpdateQuickNotificationInput,
  ): Promise<QuickNotificationDto | null>;
  deletePreset(id: string): Promise<boolean>;
  listHistory(limit?: number): Promise<NotificationLogDto[]>;
  notifyPartner(input: NotifyPartnerInput): Promise<NotificationLogDto>;
  sendQuickPreset(
    senderId: string,
    presetId: string,
  ): Promise<NotificationLogDto | null>;
  sendCustomNotification(
    senderId: string,
    input: SendCustomNotificationInput,
  ): Promise<NotificationLogDto>;
}

function toQuickNotificationDto(
  record: QuickNotificationRecord,
): QuickNotificationDto {
  return {
    id: record.id,
    title: record.title,
    body: record.body,
    icon: record.icon,
    sortOrder: record.sortOrder,
  };
}

function parseCoupleUsername(value: string): CoupleUsername {
  const parsed = usernameSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`Invalid couple username in notification log: ${value}`);
  }
  return parsed.data;
}

function getHttpStatusCode(err: unknown): number | null {
  if (typeof err === 'object' && err !== null && 'statusCode' in err) {
    const status = (err as { statusCode?: unknown }).statusCode;
    if (typeof status === 'number') {
      return status;
    }
  }
  return null;
}

function mapLogRow(row: {
  id: string;
  senderId: string | null;
  senderUsername: string | null;
  senderDisplayName: string | null;
  recipientId: string;
  recipientUsername: string;
  recipientDisplayName: string;
  title: string;
  body: string;
  category: string;
  deepLink: string;
  createdAt: Date;
}): NotificationLogDto {
  return {
    id: row.id,
    senderId: row.senderId,
    senderUsername: row.senderUsername
      ? parseCoupleUsername(row.senderUsername)
      : null,
    senderDisplayName: row.senderDisplayName,
    recipientId: row.recipientId,
    recipientUsername: parseCoupleUsername(row.recipientUsername),
    recipientDisplayName: row.recipientDisplayName,
    title: row.title,
    body: row.body,
    category: row.category,
    deepLink: row.deepLink,
    createdAt: row.createdAt.toISOString(),
  };
}

/** PostgreSQL-backed PushRepository powered by Drizzle ORM. */
export function createPgPushRepository(db: AppDatabase): PushRepository {
  const senderUsers = alias(users, 'notification_sender');
  const recipientUsers = alias(users, 'notification_recipient');

  async function findNotificationLogById(
    id: string,
  ): Promise<NotificationLogDto | null> {
    const [row] = await db
      .select({
        id: notificationLogs.id,
        senderId: notificationLogs.senderId,
        senderUsername: senderUsers.username,
        senderDisplayName: senderUsers.displayName,
        recipientId: notificationLogs.recipientId,
        recipientUsername: recipientUsers.username,
        recipientDisplayName: recipientUsers.displayName,
        title: notificationLogs.title,
        body: notificationLogs.body,
        category: notificationLogs.category,
        deepLink: notificationLogs.deepLink,
        createdAt: notificationLogs.createdAt,
      })
      .from(notificationLogs)
      .leftJoin(senderUsers, eq(notificationLogs.senderId, senderUsers.id))
      .innerJoin(
        recipientUsers,
        eq(notificationLogs.recipientId, recipientUsers.id),
      )
      .where(eq(notificationLogs.id, id))
      .limit(1);

    return row ? mapLogRow(row) : null;
  }

  async function findPresetById(
    id: string,
  ): Promise<QuickNotificationRecord | null> {
    if (!isUuid(id)) {
      return null;
    }
    const [row] = await db
      .select({
        id: quickNotifications.id,
        title: quickNotifications.title,
        body: quickNotifications.body,
        icon: quickNotifications.icon,
        sortOrder: quickNotifications.sortOrder,
        createdAt: quickNotifications.createdAt,
      })
      .from(quickNotifications)
      .where(eq(quickNotifications.id, id))
      .limit(1);

    return row ?? null;
  }

  return {
    async seedDefaultPresets(
      presets: readonly QuickNotificationDto[],
    ): Promise<void> {
      if (presets.length === 0) {
        return;
      }
      await db
        .insert(quickNotifications)
        .values(
          presets.map((preset) => ({
            id: preset.id,
            title: preset.title,
            body: preset.body,
            icon: preset.icon,
            sortOrder: preset.sortOrder,
          })),
        )
        .onConflictDoNothing({ target: quickNotifications.id });
    },

    async upsertSubscription(
      userId: string,
      input: PushSubscriptionInput,
    ): Promise<void> {
      await db
        .insert(pushSubscriptions)
        .values({
          id: randomUUID(),
          userId,
          endpoint: input.endpoint,
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          deviceLabel: input.deviceLabel ?? null,
        })
        .onConflictDoUpdate({
          target: pushSubscriptions.endpoint,
          set: {
            userId,
            p256dh: input.keys.p256dh,
            auth: input.keys.auth,
            deviceLabel: input.deviceLabel ?? null,
          },
        });
    },

    async removeSubscription(userId: string, endpoint: string): Promise<void> {
      await db
        .delete(pushSubscriptions)
        .where(
          and(
            eq(pushSubscriptions.userId, userId),
            eq(pushSubscriptions.endpoint, endpoint),
          ),
        );
    },

    async deleteSubscriptionByEndpoint(endpoint: string): Promise<void> {
      await db
        .delete(pushSubscriptions)
        .where(eq(pushSubscriptions.endpoint, endpoint));
    },

    async listSubscriptionsForUser(
      userId: string,
    ): Promise<PushSubscriptionRecord[]> {
      if (!isUuid(userId)) {
        return [];
      }
      return db
        .select({
          id: pushSubscriptions.id,
          userId: pushSubscriptions.userId,
          endpoint: pushSubscriptions.endpoint,
          p256dh: pushSubscriptions.p256dh,
          auth: pushSubscriptions.auth,
          deviceLabel: pushSubscriptions.deviceLabel,
          createdAt: pushSubscriptions.createdAt,
        })
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.userId, userId))
        .orderBy(asc(pushSubscriptions.createdAt), asc(pushSubscriptions.id));
    },

    async listPresets(): Promise<QuickNotificationRecord[]> {
      return db
        .select({
          id: quickNotifications.id,
          title: quickNotifications.title,
          body: quickNotifications.body,
          icon: quickNotifications.icon,
          sortOrder: quickNotifications.sortOrder,
          createdAt: quickNotifications.createdAt,
        })
        .from(quickNotifications)
        .orderBy(
          asc(quickNotifications.sortOrder),
          asc(quickNotifications.createdAt),
          asc(quickNotifications.id),
        );
    },

    findPresetById,

    async createPreset(
      input: CreateQuickNotificationInput,
    ): Promise<QuickNotificationRecord> {
      const [row] = await db
        .insert(quickNotifications)
        .values({
          id: randomUUID(),
          title: input.title,
          body: input.body,
          icon: input.icon,
          sortOrder: input.sortOrder,
        })
        .returning({
          id: quickNotifications.id,
          title: quickNotifications.title,
          body: quickNotifications.body,
          icon: quickNotifications.icon,
          sortOrder: quickNotifications.sortOrder,
          createdAt: quickNotifications.createdAt,
        });

      if (!row) {
        throw new Error('Failed to create quick notification preset');
      }
      return row;
    },

    async updatePreset(
      id: string,
      input: UpdateQuickNotificationInput,
    ): Promise<QuickNotificationRecord | null> {
      if (!isUuid(id)) {
        return null;
      }

      const updates: Partial<typeof quickNotifications.$inferInsert> = {};
      if (input.title !== undefined) {
        updates.title = input.title;
      }
      if (input.body !== undefined) {
        updates.body = input.body;
      }
      if (input.icon !== undefined) {
        updates.icon = input.icon;
      }
      if (input.sortOrder !== undefined) {
        updates.sortOrder = input.sortOrder;
      }

      if (Object.keys(updates).length === 0) {
        return findPresetById(id);
      }

      const [row] = await db
        .update(quickNotifications)
        .set(updates)
        .where(eq(quickNotifications.id, id))
        .returning({
          id: quickNotifications.id,
          title: quickNotifications.title,
          body: quickNotifications.body,
          icon: quickNotifications.icon,
          sortOrder: quickNotifications.sortOrder,
          createdAt: quickNotifications.createdAt,
        });

      return row ?? null;
    },

    async deletePreset(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      const deleted = await db
        .delete(quickNotifications)
        .where(eq(quickNotifications.id, id))
        .returning({ id: quickNotifications.id });

      return deleted.length > 0;
    },

    async createNotificationLog(
      input: CreateNotificationLogInput,
    ): Promise<NotificationLogDto> {
      const [inserted] = await db
        .insert(notificationLogs)
        .values({
          id: randomUUID(),
          senderId: input.senderId,
          recipientId: input.recipientId,
          title: input.title,
          body: input.body,
          category: input.category,
          deepLink: input.deepLink,
        })
        .returning({ id: notificationLogs.id });

      if (!inserted) {
        throw new Error('Failed to create notification log');
      }
      const full = await findNotificationLogById(inserted.id);
      if (!full) {
        throw new Error('Failed to load created notification log');
      }
      return full;
    },

    async listNotificationLogs(limit: number): Promise<NotificationLogDto[]> {
      const rows = await db
        .select({
          id: notificationLogs.id,
          senderId: notificationLogs.senderId,
          senderUsername: senderUsers.username,
          senderDisplayName: senderUsers.displayName,
          recipientId: notificationLogs.recipientId,
          recipientUsername: recipientUsers.username,
          recipientDisplayName: recipientUsers.displayName,
          title: notificationLogs.title,
          body: notificationLogs.body,
          category: notificationLogs.category,
          deepLink: notificationLogs.deepLink,
          createdAt: notificationLogs.createdAt,
        })
        .from(notificationLogs)
        .leftJoin(senderUsers, eq(notificationLogs.senderId, senderUsers.id))
        .innerJoin(
          recipientUsers,
          eq(notificationLogs.recipientId, recipientUsers.id),
        )
        .orderBy(desc(notificationLogs.createdAt), desc(notificationLogs.id))
        .limit(limit);

      return rows.map(mapLogRow);
    },

    async findOtherPartner(
      senderId: string,
    ): Promise<PartnerUserSummary | null> {
      if (!isUuid(senderId)) {
        return null;
      }
      const [row] = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
        })
        .from(users)
        .where(
          and(
            ne(users.id, senderId),
            inArray(users.username, [...COUPLE_USERNAMES]),
          ),
        )
        .limit(1);

      if (!row) {
        return null;
      }
      return {
        id: row.id,
        username: parseCoupleUsername(row.username),
        displayName: row.displayName,
      };
    },
  };
}

/**
 * Central Web Push, quick-preset, and notification history service.
 * Persists logs, broadcasts `notification_received` via RealtimeHub, delivers
 * VAPID Web Push to all recipient devices, and prunes stale 404/410 endpoints.
 */
export function createPushService(
  repo: PushRepository,
  options: PushServiceOptions,
): PushService {
  const { env, realtimeHub } = options;
  const vapidPublicKey = env.VAPID_PUBLIC_KEY;
  const vapidPrivateKey = env.VAPID_PRIVATE_KEY;
  const vapidSubject = env.VAPID_SUBJECT;
  const vapidConfigured = Boolean(
    vapidPublicKey && vapidPrivateKey && vapidSubject,
  );

  const logger: PushLogger | undefined =
    options.logger ??
    (env.NODE_ENV === 'test'
      ? undefined
      : {
          info: (msg) => console.info(msg),
          warn: (msg, meta) => console.warn(msg, meta),
          error: (msg, meta) => console.error(msg, meta),
        });

  const sendOptions: RequestOptions = vapidConfigured
    ? {
        vapidDetails: {
          subject: vapidSubject!,
          publicKey: vapidPublicKey!,
          privateKey: vapidPrivateKey!,
        },
        timeout: WEB_PUSH_TIMEOUT_MS,
      }
    : { timeout: WEB_PUSH_TIMEOUT_MS };

  let sendFn: WebPushSendFn | null = options.sendWebPush ?? null;
  if (!sendFn && vapidConfigured) {
    sendFn = (subscription, payload, reqOptions) =>
      webpush.sendNotification(subscription, payload, reqOptions);
  }

  async function resolvePartnerId(senderId: string): Promise<string> {
    const partner = await repo.findOtherPartner(senderId);
    if (!partner) {
      throw new PushNotFoundError('Parceiro não encontrado');
    }
    return partner.id;
  }

  const service: PushService = {
    async seedDefaultPresets(): Promise<void> {
      await repo.seedDefaultPresets(DEFAULT_QUICK_NOTIFICATIONS);
    },

    getVapidPublicKey(): string | null {
      return vapidConfigured ? (vapidPublicKey ?? null) : null;
    },

    async upsertSubscription(
      userId: string,
      input: PushSubscriptionInput,
    ): Promise<void> {
      await repo.upsertSubscription(userId, input);
    },

    async removeSubscription(userId: string, endpoint: string): Promise<void> {
      await repo.removeSubscription(userId, endpoint);
    },

    async listPresets(): Promise<QuickNotificationDto[]> {
      const records = await repo.listPresets();
      return records.map(toQuickNotificationDto);
    },

    async createPreset(
      input: CreateQuickNotificationInput,
    ): Promise<QuickNotificationDto> {
      const created = await repo.createPreset(input);
      return toQuickNotificationDto(created);
    },

    async updatePreset(
      id: string,
      input: UpdateQuickNotificationInput,
    ): Promise<QuickNotificationDto | null> {
      const updated = await repo.updatePreset(id, input);
      return updated ? toQuickNotificationDto(updated) : null;
    },

    async deletePreset(id: string): Promise<boolean> {
      return repo.deletePreset(id);
    },

    async listHistory(
      limit: number = DEFAULT_HISTORY_LIMIT,
    ): Promise<NotificationLogDto[]> {
      const safeLimit = Math.min(
        MAX_HISTORY_LIMIT,
        Math.max(1, Math.trunc(limit)),
      );
      return repo.listNotificationLogs(safeLimit);
    },

    async notifyPartner(
      input: NotifyPartnerInput,
    ): Promise<NotificationLogDto> {
      const log = await repo.createNotificationLog(input);
      realtimeHub?.sendToUser(input.recipientId, {
        type: 'notification_received',
        notification: log,
      });

      const subscriptions = await repo.listSubscriptionsForUser(
        input.recipientId,
      );
      if (subscriptions.length === 0) {
        return log;
      }

      if (!sendFn) {
        logger?.info(
          'Web Push skipped: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT are not all configured.',
        );
        return log;
      }

      const payload = JSON.stringify({
        title: input.title,
        body: input.body,
        deepLink: input.deepLink,
      });

      const results = await Promise.allSettled(
        subscriptions.map(async (sub) => {
          try {
            await sendFn(
              {
                endpoint: sub.endpoint,
                keys: {
                  p256dh: sub.p256dh,
                  auth: sub.auth,
                },
              },
              payload,
              sendOptions,
            );
          } catch (err: unknown) {
            const statusCode = getHttpStatusCode(err);
            if (statusCode === 404 || statusCode === 410) {
              await repo.deleteSubscriptionByEndpoint(sub.endpoint);
              logger?.info(
                `Removed stale push subscription (HTTP ${statusCode}).`,
              );
              return;
            }
            logger?.warn('Web Push delivery failed', {
              statusCode,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }),
      );

      for (const result of results) {
        if (result.status === 'rejected') {
          const reason: unknown = result.reason;
          const meta = {
            error: reason instanceof Error ? reason.message : String(reason),
          };
          if (logger?.error) {
            logger.error('Failed to prune stale push subscription', meta);
          } else {
            logger?.warn('Failed to prune stale push subscription', meta);
          }
        }
      }
      return log;
    },

    async sendQuickPreset(
      senderId: string,
      presetId: string,
    ): Promise<NotificationLogDto | null> {
      const preset = await repo.findPresetById(presetId);
      if (!preset) {
        return null;
      }
      const recipientId = await resolvePartnerId(senderId);
      return service.notifyPartner({
        senderId,
        recipientId,
        title: preset.title,
        body: preset.body,
        category: 'quick_preset',
        deepLink: DEFAULT_NOTIFICATIONS_DEEP_LINK,
      });
    },

    async sendCustomNotification(
      senderId: string,
      input: SendCustomNotificationInput,
    ): Promise<NotificationLogDto> {
      const recipientId = await resolvePartnerId(senderId);
      return service.notifyPartner({
        senderId,
        recipientId,
        title: input.title,
        body: input.body,
        category: 'custom',
        deepLink: DEFAULT_NOTIFICATIONS_DEEP_LINK,
      });
    },
  };

  return service;
}
