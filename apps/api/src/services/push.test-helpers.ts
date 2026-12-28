import { randomUUID } from 'node:crypto';
import type {
  CoupleUsername,
  CreateQuickNotificationInput,
  NotificationLogDto,
  PushSubscriptionInput,
  QuickNotificationDto,
  UpdateQuickNotificationInput,
} from '@nos/shared';
import { isUuid } from './media.service.js';
import type {
  CreateNotificationLogInput,
  PartnerUserSummary,
  PushRepository,
  PushSubscriptionRecord,
  QuickNotificationRecord,
} from './push.service.js';

export interface InMemoryPushUser {
  id: string;
  username: CoupleUsername;
  displayName: string;
}

export interface InMemoryPushRepositoryOptions {
  getUsers: () => InMemoryPushUser[];
  now?: () => Date;
}

export interface InMemoryPushRepository extends PushRepository {
  getAllSubscriptions(): PushSubscriptionRecord[];
}

function cloneSubscription(
  record: PushSubscriptionRecord,
): PushSubscriptionRecord {
  return {
    ...record,
    createdAt: new Date(record.createdAt.getTime()),
  };
}

function clonePreset(
  record: QuickNotificationRecord,
): QuickNotificationRecord {
  return {
    ...record,
    createdAt: new Date(record.createdAt.getTime()),
  };
}

/**
 * Deterministic in-memory PushRepository for unit, route, and CLI tests.
 * Zero test-framework imports so sibling tasks can reuse it directly.
 */
export function createInMemoryPushRepository(
  opts: InMemoryPushRepositoryOptions,
): InMemoryPushRepository {
  const now = opts.now ?? (() => new Date());
  const subscriptionsByEndpoint = new Map<string, PushSubscriptionRecord>();
  const presetsById = new Map<string, QuickNotificationRecord>();
  const logs: Array<CreateNotificationLogInput & { id: string; createdAt: Date }> =
    [];

  function toLogDto(
    entry: CreateNotificationLogInput & { id: string; createdAt: Date },
  ): NotificationLogDto {
    const users = opts.getUsers();
    const sender = entry.senderId
      ? users.find((user) => user.id === entry.senderId) ?? null
      : null;
    const recipient = users.find((user) => user.id === entry.recipientId);
    if (!recipient) {
      throw new Error(`Recipient not found: ${entry.recipientId}`);
    }

    return {
      id: entry.id,
      senderId: entry.senderId,
      senderUsername: sender?.username ?? null,
      senderDisplayName: sender?.displayName ?? null,
      recipientId: recipient.id,
      recipientUsername: recipient.username,
      recipientDisplayName: recipient.displayName,
      title: entry.title,
      body: entry.body,
      category: entry.category,
      deepLink: entry.deepLink,
      createdAt: entry.createdAt.toISOString(),
    };
  }

  return {
    async seedDefaultPresets(
      presets: readonly QuickNotificationDto[],
    ): Promise<void> {
      const seedTime = new Date(now().getTime());
      for (const preset of presets) {
        if (presetsById.has(preset.id)) {
          continue;
        }
        presetsById.set(preset.id, {
          id: preset.id,
          title: preset.title,
          body: preset.body,
          icon: preset.icon,
          sortOrder: preset.sortOrder,
          createdAt: new Date(seedTime.getTime()),
        });
      }
    },

    async upsertSubscription(
      userId: string,
      input: PushSubscriptionInput,
    ): Promise<void> {
      const existing = subscriptionsByEndpoint.get(input.endpoint);
      if (existing) {
        existing.userId = userId;
        existing.p256dh = input.keys.p256dh;
        existing.auth = input.keys.auth;
        existing.deviceLabel = input.deviceLabel ?? null;
        return;
      }

      subscriptionsByEndpoint.set(input.endpoint, {
        id: randomUUID(),
        userId,
        endpoint: input.endpoint,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        deviceLabel: input.deviceLabel ?? null,
        createdAt: new Date(now().getTime()),
      });
    },

    async removeSubscription(userId: string, endpoint: string): Promise<void> {
      const existing = subscriptionsByEndpoint.get(endpoint);
      if (existing && existing.userId === userId) {
        subscriptionsByEndpoint.delete(endpoint);
      }
    },

    async deleteSubscriptionByEndpoint(endpoint: string): Promise<void> {
      subscriptionsByEndpoint.delete(endpoint);
    },

    async listSubscriptionsForUser(
      userId: string,
    ): Promise<PushSubscriptionRecord[]> {
      if (!isUuid(userId)) {
        return [];
      }
      return [...subscriptionsByEndpoint.values()]
        .filter((sub) => sub.userId === userId)
        .sort((a, b) => {
          const timeDiff = a.createdAt.getTime() - b.createdAt.getTime();
          return timeDiff !== 0 ? timeDiff : a.id.localeCompare(b.id);
        })
        .map(cloneSubscription);
    },

    async listPresets(): Promise<QuickNotificationRecord[]> {
      return [...presetsById.values()]
        .sort((a, b) => {
          if (a.sortOrder !== b.sortOrder) {
            return a.sortOrder - b.sortOrder;
          }
          const timeDiff = a.createdAt.getTime() - b.createdAt.getTime();
          return timeDiff !== 0 ? timeDiff : a.id.localeCompare(b.id);
        })
        .map(clonePreset);
    },

    async findPresetById(id: string): Promise<QuickNotificationRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const preset = presetsById.get(id);
      return preset ? clonePreset(preset) : null;
    },

    async createPreset(
      input: CreateQuickNotificationInput,
    ): Promise<QuickNotificationRecord> {
      const record: QuickNotificationRecord = {
        id: randomUUID(),
        title: input.title,
        body: input.body,
        icon: input.icon,
        sortOrder: input.sortOrder,
        createdAt: new Date(now().getTime()),
      };
      presetsById.set(record.id, record);
      return clonePreset(record);
    },

    async updatePreset(
      id: string,
      input: UpdateQuickNotificationInput,
    ): Promise<QuickNotificationRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const existing = presetsById.get(id);
      if (!existing) {
        return null;
      }
      if (input.title !== undefined) {
        existing.title = input.title;
      }
      if (input.body !== undefined) {
        existing.body = input.body;
      }
      if (input.icon !== undefined) {
        existing.icon = input.icon;
      }
      if (input.sortOrder !== undefined) {
        existing.sortOrder = input.sortOrder;
      }
      return clonePreset(existing);
    },

    async deletePreset(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      return presetsById.delete(id);
    },

    async createNotificationLog(
      input: CreateNotificationLogInput,
    ): Promise<NotificationLogDto> {
      const entry = {
        ...input,
        id: randomUUID(),
        createdAt: new Date(now().getTime()),
      };
      logs.push(entry);
      return toLogDto(entry);
    },

    async listNotificationLogs(limit: number): Promise<NotificationLogDto[]> {
      return [...logs]
        .sort((a, b) => {
          const timeDiff = b.createdAt.getTime() - a.createdAt.getTime();
          return timeDiff !== 0 ? timeDiff : b.id.localeCompare(a.id);
        })
        .slice(0, limit)
        .map(toLogDto);
    },

    async findOtherPartner(
      senderId: string,
    ): Promise<PartnerUserSummary | null> {
      if (!isUuid(senderId)) {
        return null;
      }
      const other = opts.getUsers().find((user) => user.id !== senderId);
      if (!other) {
        return null;
      }
      return {
        id: other.id,
        username: other.username,
        displayName: other.displayName,
      };
    },

    getAllSubscriptions(): PushSubscriptionRecord[] {
      return [...subscriptionsByEndpoint.values()].map(cloneSubscription);
    },
  };
}
