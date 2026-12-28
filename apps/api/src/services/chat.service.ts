import {
  COUPLE_USERNAMES,
  usernameSchema,
  type AuthUser,
  type ChatMediaItemDto,
  type ChatMessageDto,
  type CoupleUsername,
  type CreateChatMessageInput,
  type MediaAttachment,
} from '@nos/shared';
import { and, asc, count, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '../db/client.js';
import {
  chatMessageMedia,
  chatMessages,
  mediaFiles,
  users,
} from '../db/schema.js';
import { isUuid, type MediaRepository } from './media.service.js';
import type { PartnerUserSummary, PushService } from './push.service.js';
import type { RealtimeHub } from './realtime.hub.js';

const DEFAULT_MESSAGES_LIMIT = 30;
const DEFAULT_MEDIA_LIMIT = 60;
const MAX_CHAT_LIMIT = 100;
const MAX_PUSH_PREVIEW_LENGTH = 120;
const CHAT_DEEP_LINK = '/app/chat';

export class ChatValidationError extends Error {
  readonly statusCode: 400;

  constructor(message: string) {
    super(message);
    this.name = 'ChatValidationError';
    this.statusCode = 400;
  }
}

export interface ChatMessagePage {
  messages: ChatMessageDto[];
  nextCursor: string | null;
}

export interface CreateChatMessageRecordInput {
  senderId: string;
  body: string;
  mediaIds: string[];
  createdAt?: Date;
}

export interface LatestChatMessageRecord {
  senderUsername: CoupleUsername;
  senderDisplayName: string;
  body: string;
  mediaCount: number;
  createdAt: Date;
}

export interface LatestChatMessagePreview {
  senderUsername: CoupleUsername;
  senderDisplayName: string;
  preview: string;
  createdAt: string;
}

export interface ChatRepository {
  listMessages(opts: {
    before?: string;
    limit: number;
  }): Promise<ChatMessagePage>;
  createMessage(input: CreateChatMessageRecordInput): Promise<ChatMessageDto>;
  markPartnerMessagesRead(
    readerId: string,
    readAt: Date,
  ): Promise<{ readAt: string; updatedCount: number }>;
  listSharedMedia(opts: { limit: number }): Promise<ChatMediaItemDto[]>;
  findLatestMessage(): Promise<LatestChatMessageRecord | null>;
  findOtherPartner(senderId: string): Promise<PartnerUserSummary | null>;
}

export interface ChatLogger {
  warn(message: string, meta?: Record<string, unknown>): void;
}

export interface ChatServiceOptions {
  mediaRepo: Pick<MediaRepository, 'findMediaById'>;
  realtimeHub?: RealtimeHub;
  pushService?: Pick<PushService, 'notifyPartner'>;
  logger?: ChatLogger;
  now?: () => Date;
}

export interface ChatService {
  listMessages(opts?: {
    before?: string;
    limit?: number;
  }): Promise<ChatMessagePage>;
  sendMessage(
    sender: AuthUser,
    input: CreateChatMessageInput,
  ): Promise<ChatMessageDto>;
  markPartnerMessagesRead(
    reader: AuthUser,
  ): Promise<{ readAt: string; updatedCount: number }>;
  listSharedMedia(opts?: { limit?: number }): Promise<ChatMediaItemDto[]>;
  getLatestMessagePreview(): Promise<LatestChatMessagePreview | null>;
}

interface JoinedChatMessageRow {
  id: string;
  senderId: string;
  senderUsername: string;
  senderDisplayName: string;
  body: string;
  readAt: Date | null;
  createdAt: Date;
}

function clampLimit(value: number | undefined, fallback: number): number {
  const candidate = value ?? fallback;
  if (!Number.isFinite(candidate)) {
    return fallback;
  }
  return Math.min(MAX_CHAT_LIMIT, Math.max(1, Math.trunc(candidate)));
}

function parseCoupleUsername(value: string): CoupleUsername {
  const parsed = usernameSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`Invalid couple username in chat record: ${value}`);
  }
  return parsed.data;
}

function formatChatPushPreview(body: string, mediaCount: number): string {
  if (body.length > 0) {
    const codePoints = Array.from(body);
    if (codePoints.length <= MAX_PUSH_PREVIEW_LENGTH) {
      return body;
    }
    return `${codePoints
      .slice(0, MAX_PUSH_PREVIEW_LENGTH - 1)
      .join('')
      .trimEnd()}…`;
  }
  return mediaCount === 1 ? 'Enviou uma foto' : `Enviou ${mediaCount} fotos`;
}

async function validateChatMediaIds(
  mediaRepo: Pick<MediaRepository, 'findMediaById'>,
  mediaIds: string[],
): Promise<string[]> {
  const normalizedIds = [...new Set(mediaIds.map((id) => id.toLowerCase()))];
  const canonicalIds: string[] = [];
  const seenCanonical = new Set<string>();
  for (const mediaId of normalizedIds) {
    if (!isUuid(mediaId)) {
      throw new ChatValidationError('ID de mídia inválido');
    }
    const record = await mediaRepo.findMediaById(mediaId);
    if (!record) {
      throw new ChatValidationError('Mídia não encontrada');
    }
    if (record.visibilityScope !== 'private_chat') {
      throw new ChatValidationError('Mídia não pertence ao escopo do chat');
    }
    const canonicalId = record.id.toLowerCase();
    if (!seenCanonical.has(canonicalId)) {
      seenCanonical.add(canonicalId);
      canonicalIds.push(record.id);
    }
  }
  return canonicalIds;
}

async function hydrateMessages(
  db: AppDatabase,
  rows: JoinedChatMessageRow[],
): Promise<ChatMessageDto[]> {
  if (rows.length === 0) {
    return [];
  }

  const messageIds = rows.map((row) => row.id);
  const mediaRows = await db
    .select({
      messageId: chatMessageMedia.messageId,
      mediaId: mediaFiles.id,
      width: mediaFiles.width,
      height: mediaFiles.height,
    })
    .from(chatMessageMedia)
    .innerJoin(mediaFiles, eq(chatMessageMedia.mediaId, mediaFiles.id))
    .where(inArray(chatMessageMedia.messageId, messageIds))
    .orderBy(asc(chatMessageMedia.sortOrder), asc(chatMessageMedia.mediaId));

  const mediaByMessage = new Map<string, MediaAttachment[]>();
  for (const row of mediaRows) {
    const list = mediaByMessage.get(row.messageId) ?? [];
    list.push({
      id: row.mediaId,
      url: `/api/media/${row.mediaId}`,
      width: row.width,
      height: row.height,
    });
    mediaByMessage.set(row.messageId, list);
  }

  return rows.map((row) => ({
    id: row.id,
    sender: {
      id: row.senderId,
      username: parseCoupleUsername(row.senderUsername),
      displayName: row.senderDisplayName,
    },
    body: row.body,
    media: mediaByMessage.get(row.id) ?? [],
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  }));
}

/** PostgreSQL-backed ChatRepository powered by Drizzle ORM. */
export function createPgChatRepository(db: AppDatabase): ChatRepository {
  const cursorMsg = alias(chatMessages, 'chat_cursor');

  async function selectMessageRowsById(
    id: string,
  ): Promise<JoinedChatMessageRow[]> {
    return db
      .select({
        id: chatMessages.id,
        senderId: users.id,
        senderUsername: users.username,
        senderDisplayName: users.displayName,
        body: chatMessages.body,
        readAt: chatMessages.readAt,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .innerJoin(users, eq(chatMessages.senderId, users.id))
      .where(eq(chatMessages.id, id))
      .limit(1);
  }

  return {
    async listMessages(opts: {
      before?: string;
      limit: number;
    }): Promise<ChatMessagePage> {
      const beforeId = opts.before;
      if (beforeId !== undefined && !isUuid(beforeId)) {
        throw new ChatValidationError('Cursor inválido');
      }

      const baseSelect = {
        id: chatMessages.id,
        senderId: users.id,
        senderUsername: users.username,
        senderDisplayName: users.displayName,
        body: chatMessages.body,
        readAt: chatMessages.readAt,
        createdAt: chatMessages.createdAt,
      };

      const rows = beforeId
        ? await db
            .select(baseSelect)
            .from(chatMessages)
            .innerJoin(users, eq(chatMessages.senderId, users.id))
            .innerJoin(cursorMsg, eq(cursorMsg.id, beforeId))
            .where(
              sql`(${chatMessages.createdAt}, ${chatMessages.id}) < (${cursorMsg.createdAt}, ${cursorMsg.id})`,
            )
            .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
            .limit(opts.limit + 1)
        : await db
            .select(baseSelect)
            .from(chatMessages)
            .innerJoin(users, eq(chatMessages.senderId, users.id))
            .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
            .limit(opts.limit + 1);

      const hasMore = rows.length > opts.limit;
      const pageRows = rows.slice(0, opts.limit).reverse();
      const messages = await hydrateMessages(db, pageRows);
      const nextCursor =
        hasMore && pageRows.length > 0 ? pageRows[0]!.id : null;

      return { messages, nextCursor };
    },

    async createMessage(
      input: CreateChatMessageRecordInput,
    ): Promise<ChatMessageDto> {
      const uniqueMediaIds = [
        ...new Set(input.mediaIds.map((mediaId) => mediaId.toLowerCase())),
      ];

      const createdId = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(chatMessages)
          .values({
            senderId: input.senderId,
            body: input.body,
            ...(input.createdAt ? { createdAt: input.createdAt } : {}),
          })
          .returning({ id: chatMessages.id });

        if (!inserted) {
          throw new Error('Failed to create chat message');
        }

        if (uniqueMediaIds.length > 0) {
          await tx.insert(chatMessageMedia).values(
            uniqueMediaIds.map((mediaId, index) => ({
              messageId: inserted.id,
              mediaId,
              sortOrder: index,
            })),
          );
        }

        return inserted.id;
      });

      const rows = await selectMessageRowsById(createdId);
      const hydrated = await hydrateMessages(db, rows);
      if (!hydrated[0]) {
        throw new Error('Failed to load created chat message');
      }
      return hydrated[0];
    },

    async markPartnerMessagesRead(
      readerId: string,
      readAt: Date,
    ): Promise<{ readAt: string; updatedCount: number }> {
      if (!isUuid(readerId)) {
        return { readAt: readAt.toISOString(), updatedCount: 0 };
      }

      const updated = await db
        .update(chatMessages)
        .set({ readAt })
        .where(
          and(ne(chatMessages.senderId, readerId), isNull(chatMessages.readAt)),
        )
        .returning({ id: chatMessages.id });

      return {
        readAt: readAt.toISOString(),
        updatedCount: updated.length,
      };
    },

    async listSharedMedia(opts: {
      limit: number;
    }): Promise<ChatMediaItemDto[]> {
      const rows = await db
        .select({
          id: mediaFiles.id,
          messageId: chatMessages.id,
          width: mediaFiles.width,
          height: mediaFiles.height,
          senderId: users.id,
          senderUsername: users.username,
          senderDisplayName: users.displayName,
          createdAt: chatMessages.createdAt,
        })
        .from(chatMessageMedia)
        .innerJoin(chatMessages, eq(chatMessageMedia.messageId, chatMessages.id))
        .innerJoin(mediaFiles, eq(chatMessageMedia.mediaId, mediaFiles.id))
        .innerJoin(users, eq(chatMessages.senderId, users.id))
        .orderBy(
          desc(chatMessages.createdAt),
          desc(chatMessages.id),
          asc(chatMessageMedia.sortOrder),
          asc(chatMessageMedia.mediaId),
        )
        .limit(opts.limit);

      return rows.map((row) => ({
        id: row.id,
        messageId: row.messageId,
        url: `/api/media/${row.id}`,
        width: row.width,
        height: row.height,
        sender: {
          id: row.senderId,
          username: parseCoupleUsername(row.senderUsername),
          displayName: row.senderDisplayName,
        },
        createdAt: row.createdAt.toISOString(),
      }));
    },

    async findLatestMessage(): Promise<LatestChatMessageRecord | null> {
      const [row] = await db
        .select({
          id: chatMessages.id,
          senderUsername: users.username,
          senderDisplayName: users.displayName,
          body: chatMessages.body,
          createdAt: chatMessages.createdAt,
        })
        .from(chatMessages)
        .innerJoin(users, eq(chatMessages.senderId, users.id))
        .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
        .limit(1);

      if (!row) {
        return null;
      }

      const [mediaCountRow] = await db
        .select({ total: count() })
        .from(chatMessageMedia)
        .where(eq(chatMessageMedia.messageId, row.id));

      return {
        senderUsername: parseCoupleUsername(row.senderUsername),
        senderDisplayName: row.senderDisplayName,
        body: row.body,
        mediaCount: Number(mediaCountRow?.total ?? 0),
        createdAt: row.createdAt,
      };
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
 * Private 1:1 couple chat service enforcing `private_chat` media scope checks,
 * atomic persistence, live WebSocket broadcast, read receipts, and focus-aware
 * Web Push delivery that never fails an already-persisted message.
 */
export function createChatService(
  repo: ChatRepository,
  options: ChatServiceOptions,
): ChatService {
  const { mediaRepo, realtimeHub, pushService } = options;
  const now = options.now ?? (() => new Date());
  const logger: ChatLogger | undefined =
    options.logger ??
    (process.env.NODE_ENV === 'test'
      ? undefined
      : {
          warn: (message, meta) => console.warn(message, meta),
        });

  return {
    async listMessages(opts?: {
      before?: string;
      limit?: number;
    }): Promise<ChatMessagePage> {
      const before = opts?.before;
      if (before !== undefined && !isUuid(before)) {
        throw new ChatValidationError('Cursor inválido');
      }
      return repo.listMessages({
        before,
        limit: clampLimit(opts?.limit, DEFAULT_MESSAGES_LIMIT),
      });
    },

    async sendMessage(
      sender: AuthUser,
      input: CreateChatMessageInput,
    ): Promise<ChatMessageDto> {
      const body = input.body.trim();
      const mediaIds = await validateChatMediaIds(mediaRepo, input.mediaIds);
      if (body.length === 0 && mediaIds.length === 0) {
        throw new ChatValidationError(
          'Mensagem precisa de texto ou pelo menos uma foto',
        );
      }

      const message = await repo.createMessage({
        senderId: sender.id,
        body,
        mediaIds,
      });

      realtimeHub?.broadcast({
        type: 'chat_message',
        message,
      });

      if (pushService) {
        try {
          const partner = await repo.findOtherPartner(sender.id);
          if (partner && !realtimeHub?.isChatFocused(partner.id)) {
            await pushService.notifyPartner({
              senderId: sender.id,
              recipientId: partner.id,
              title: sender.displayName,
              body: formatChatPushPreview(body, mediaIds.length),
              category: 'chat',
              deepLink: CHAT_DEEP_LINK,
            });
          }
        } catch (err: unknown) {
          logger?.warn('Chat push notification failed', {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      return message;
    },

    async markPartnerMessagesRead(
      reader: AuthUser,
    ): Promise<{ readAt: string; updatedCount: number }> {
      const result = await repo.markPartnerMessagesRead(reader.id, now());
      if (result.updatedCount > 0) {
        realtimeHub?.broadcast({
          type: 'chat_read',
          readerUsername: reader.username,
          readAt: result.readAt,
        });
      }
      return result;
    },

    async listSharedMedia(opts?: {
      limit?: number;
    }): Promise<ChatMediaItemDto[]> {
      return repo.listSharedMedia({
        limit: clampLimit(opts?.limit, DEFAULT_MEDIA_LIMIT),
      });
    },

    async getLatestMessagePreview(): Promise<LatestChatMessagePreview | null> {
      const latest = await repo.findLatestMessage();
      if (!latest) {
        return null;
      }
      return {
        senderUsername: latest.senderUsername,
        senderDisplayName: latest.senderDisplayName,
        preview: formatChatPushPreview(latest.body, latest.mediaCount),
        createdAt: latest.createdAt.toISOString(),
      };
    },
  };
}
