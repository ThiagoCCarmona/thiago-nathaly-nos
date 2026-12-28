import { randomUUID } from 'node:crypto';
import type {
  ChatMediaItemDto,
  ChatMessageDto,
  CoupleUsername,
  MediaAttachment,
} from '@nos/shared';
import {
  ChatValidationError,
  type ChatMessagePage,
  type ChatRepository,
  type CreateChatMessageRecordInput,
  type LatestChatMessageRecord,
} from './chat.service.js';
import { isUuid, type MediaRepository } from './media.service.js';
import type { PartnerUserSummary } from './push.service.js';

export interface InMemoryChatUser {
  id: string;
  username: CoupleUsername;
  displayName: string;
}

export interface InMemoryChatRepositoryOptions {
  getUsers: () => ReadonlyArray<InMemoryChatUser>;
  mediaRepo: Pick<MediaRepository, 'findMediaById'>;
  now?: () => Date;
}

export interface InMemoryChatRepository extends ChatRepository {
  getAllMessages(): ChatMessageDto[];
}

interface StoredChatMessage {
  id: string;
  senderId: string;
  body: string;
  mediaIds: string[];
  readAt: Date | null;
  createdAt: Date;
}

function compareIdsAsc(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareMessagesDesc(
  a: { createdAt: Date; id: string },
  b: { createdAt: Date; id: string },
): number {
  const timeDiff = b.createdAt.getTime() - a.createdAt.getTime();
  if (timeDiff !== 0) {
    return timeDiff;
  }
  return compareIdsAsc(b.id, a.id);
}

/**
 * Deterministic in-memory ChatRepository for unit and route integration tests.
 * Zero test-framework imports so sibling tasks can reuse it directly.
 */
export function createInMemoryChatRepository(
  opts: InMemoryChatRepositoryOptions,
): InMemoryChatRepository {
  const now = opts.now ?? (() => new Date());
  const messagesById = new Map<string, StoredChatMessage>();

  function requireSender(senderId: string): InMemoryChatUser {
    const user = opts.getUsers().find((candidate) => candidate.id === senderId);
    if (!user) {
      throw new Error(`Sender not found in in-memory users: ${senderId}`);
    }
    return user;
  }

  async function hydrateMessage(
    stored: StoredChatMessage,
  ): Promise<ChatMessageDto> {
    const sender = requireSender(stored.senderId);
    const media: MediaAttachment[] = [];

    for (const mediaId of stored.mediaIds) {
      const record = await opts.mediaRepo.findMediaById(mediaId);
      if (!record) {
        continue;
      }
      media.push({
        id: record.id,
        url: `/api/media/${record.id}`,
        width: record.width,
        height: record.height,
      });
    }

    return {
      id: stored.id,
      sender: {
        id: sender.id,
        username: sender.username,
        displayName: sender.displayName,
      },
      body: stored.body,
      media,
      readAt: stored.readAt ? stored.readAt.toISOString() : null,
      createdAt: stored.createdAt.toISOString(),
    };
  }

  return {
    async listMessages(query: {
      before?: string;
      limit: number;
    }): Promise<ChatMessagePage> {
      let filtered = [...messagesById.values()].sort(compareMessagesDesc);

      if (query.before !== undefined) {
        if (!isUuid(query.before)) {
          throw new ChatValidationError('Cursor inválido');
        }
        const cursor = messagesById.get(query.before.toLowerCase());
        if (!cursor) {
          return { messages: [], nextCursor: null };
        }
        filtered = filtered.filter((msg) => compareMessagesDesc(msg, cursor) > 0);
      }

      const slice = filtered.slice(0, query.limit + 1);
      const hasMore = slice.length > query.limit;
      const pageRecords = slice.slice(0, query.limit).reverse();
      const messages = await Promise.all(pageRecords.map(hydrateMessage));
      const nextCursor =
        hasMore && pageRecords.length > 0 ? pageRecords[0]!.id : null;

      return { messages, nextCursor };
    },

    async createMessage(
      input: CreateChatMessageRecordInput,
    ): Promise<ChatMessageDto> {
      const createdAt = input.createdAt
        ? new Date(input.createdAt.getTime())
        : new Date(now().getTime());
      const stored: StoredChatMessage = {
        id: randomUUID(),
        senderId: input.senderId,
        body: input.body,
        mediaIds: [
          ...new Set(input.mediaIds.map((mediaId) => mediaId.toLowerCase())),
        ],
        readAt: null,
        createdAt,
      };
      messagesById.set(stored.id, stored);
      return hydrateMessage(stored);
    },

    async markPartnerMessagesRead(
      readerId: string,
      readAt: Date,
    ): Promise<{ readAt: string; updatedCount: number }> {
      if (!isUuid(readerId)) {
        return { readAt: readAt.toISOString(), updatedCount: 0 };
      }

      let updatedCount = 0;
      for (const msg of messagesById.values()) {
        if (msg.senderId !== readerId && msg.readAt === null) {
          msg.readAt = new Date(readAt.getTime());
          updatedCount += 1;
        }
      }

      return {
        readAt: readAt.toISOString(),
        updatedCount,
      };
    },

    async listSharedMedia(query: {
      limit: number;
    }): Promise<ChatMediaItemDto[]> {
      const orderedMessages = [...messagesById.values()].sort(
        compareMessagesDesc,
      );
      const items: ChatMediaItemDto[] = [];

      for (const msg of orderedMessages) {
        if (msg.mediaIds.length === 0) {
          continue;
        }
        const sender = requireSender(msg.senderId);
        for (const mediaId of msg.mediaIds) {
          const record = await opts.mediaRepo.findMediaById(mediaId);
          if (!record) {
            continue;
          }
          items.push({
            id: record.id,
            messageId: msg.id,
            url: `/api/media/${record.id}`,
            width: record.width,
            height: record.height,
            sender: {
              id: sender.id,
              username: sender.username,
              displayName: sender.displayName,
            },
            createdAt: msg.createdAt.toISOString(),
          });
          if (items.length >= query.limit) {
            return items;
          }
        }
      }

      return items;
    },

    async findLatestMessage(): Promise<LatestChatMessageRecord | null> {
      const latest = [...messagesById.values()].sort(compareMessagesDesc)[0];
      if (!latest) {
        return null;
      }
      const sender = requireSender(latest.senderId);
      return {
        senderUsername: sender.username,
        senderDisplayName: sender.displayName,
        body: latest.body,
        mediaCount: latest.mediaIds.length,
        createdAt: new Date(latest.createdAt.getTime()),
      };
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

    getAllMessages(): ChatMessageDto[] {
      return [...messagesById.values()]
        .sort((a, b) => -compareMessagesDesc(a, b))
        .map((msg) => {
          const sender = requireSender(msg.senderId);
          return {
            id: msg.id,
            sender: {
              id: sender.id,
              username: sender.username,
              displayName: sender.displayName,
            },
            body: msg.body,
            media: msg.mediaIds.map((id) => ({
              id,
              url: `/api/media/${id}`,
              width: null,
              height: null,
            })),
            readAt: msg.readAt ? msg.readAt.toISOString() : null,
            createdAt: msg.createdAt.toISOString(),
          };
        });
    },
  };
}
