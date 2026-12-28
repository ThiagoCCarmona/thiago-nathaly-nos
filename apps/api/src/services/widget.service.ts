import {
  widgetSummaryDtoSchema,
  widgetTokenCreatedDtoSchema,
  widgetTokenDtoSchema,
  type WidgetSummaryDto,
  type WidgetTokenCreatedDto,
  type WidgetTokenDto,
} from '@nos/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { widgetTokens } from '../db/schema.js';
import { generateSessionToken, hashToken } from '../lib/crypto.js';
import type { CalendarService } from './calendar.service.js';
import type { ChatService } from './chat.service.js';
import { isUuid } from './media.service.js';
import type { ShowcaseService } from './showcase.service.js';

const WIDGET_TOKEN_PREFIX = 'nosw_';
const MAX_WIDGET_COUNTERS = 4;

export interface WidgetTokenRecord {
  id: string;
  userId: string;
  label: string;
  tokenHash: string;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export interface CreateWidgetTokenRecordInput {
  userId: string;
  label: string;
  tokenHash: string;
  createdAt: Date;
}

export interface WidgetRepository {
  listActiveTokensByUser(userId: string): Promise<WidgetTokenRecord[]>;
  createToken(input: CreateWidgetTokenRecordInput): Promise<WidgetTokenRecord>;
  revokeToken(
    id: string,
    userId: string,
    revokedAt: Date,
  ): Promise<boolean>;
  findActiveTokenByHash(tokenHash: string): Promise<WidgetTokenRecord | null>;
  touchTokenLastUsed(id: string, lastUsedAt: Date): Promise<void>;
}

export interface WidgetServiceDependencies {
  showcaseService: Pick<
    ShowcaseService,
    'getCoupleSettings' | 'listCounters'
  >;
  chatService: Pick<ChatService, 'getLatestMessagePreview'>;
  calendarService: Pick<CalendarService, 'getNextUpcomingEvent'>;
  now?: () => Date;
}

export interface WidgetService {
  listTokens(userId: string): Promise<WidgetTokenDto[]>;
  createToken(userId: string, label: string): Promise<WidgetTokenCreatedDto>;
  revokeToken(id: string, userId: string): Promise<boolean>;
  verifyToken(rawToken: string): Promise<{ tokenId: string; userId: string } | null>;
  getSummary(): Promise<WidgetSummaryDto>;
}

function toWidgetTokenDto(record: WidgetTokenRecord): WidgetTokenDto {
  return widgetTokenDtoSchema.parse({
    id: record.id,
    label: record.label,
    lastUsedAt: record.lastUsedAt ? record.lastUsedAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
  });
}

const widgetTokenSelectColumns = {
  id: widgetTokens.id,
  userId: widgetTokens.userId,
  label: widgetTokens.label,
  tokenHash: widgetTokens.tokenHash,
  revokedAt: widgetTokens.revokedAt,
  lastUsedAt: widgetTokens.lastUsedAt,
  createdAt: widgetTokens.createdAt,
};

/** PostgreSQL-backed WidgetRepository powered by Drizzle ORM. */
export function createPgWidgetRepository(db: AppDatabase): WidgetRepository {
  return {
    async listActiveTokensByUser(userId: string): Promise<WidgetTokenRecord[]> {
      if (!isUuid(userId)) {
        return [];
      }
      return db
        .select(widgetTokenSelectColumns)
        .from(widgetTokens)
        .where(
          and(eq(widgetTokens.userId, userId), isNull(widgetTokens.revokedAt)),
        )
        .orderBy(desc(widgetTokens.createdAt), desc(widgetTokens.id));
    },

    async createToken(
      input: CreateWidgetTokenRecordInput,
    ): Promise<WidgetTokenRecord> {
      const [row] = await db
        .insert(widgetTokens)
        .values({
          userId: input.userId,
          label: input.label,
          tokenHash: input.tokenHash,
          revokedAt: null,
          lastUsedAt: null,
          createdAt: input.createdAt,
        })
        .returning(widgetTokenSelectColumns);

      if (!row) {
        throw new Error('Failed to create widget token');
      }
      return row;
    },

    async revokeToken(
      id: string,
      userId: string,
      revokedAt: Date,
    ): Promise<boolean> {
      if (!isUuid(id) || !isUuid(userId)) {
        return false;
      }
      const updated = await db
        .update(widgetTokens)
        .set({ revokedAt })
        .where(
          and(
            eq(widgetTokens.id, id),
            eq(widgetTokens.userId, userId),
            isNull(widgetTokens.revokedAt),
          ),
        )
        .returning({ id: widgetTokens.id });

      return updated.length > 0;
    },

    async findActiveTokenByHash(
      tokenHash: string,
    ): Promise<WidgetTokenRecord | null> {
      const [row] = await db
        .select(widgetTokenSelectColumns)
        .from(widgetTokens)
        .where(
          and(
            eq(widgetTokens.tokenHash, tokenHash),
            isNull(widgetTokens.revokedAt),
          ),
        )
        .limit(1);

      return row ?? null;
    },

    async touchTokenLastUsed(id: string, lastUsedAt: Date): Promise<void> {
      if (!isUuid(id)) {
        return;
      }
      await db
        .update(widgetTokens)
        .set({ lastUsedAt })
        .where(and(eq(widgetTokens.id, id), isNull(widgetTokens.revokedAt)));
    },
  };
}

/**
 * Widget Readiness service issuing revocable SHA-256-hashed bearer tokens
 * (`nosw_*`) and projecting a strictly scoped summary DTO with zero secret
 * gifts, GPS coordinates, or SAC transcripts.
 */
export function createWidgetService(
  repo: WidgetRepository,
  deps: WidgetServiceDependencies,
): WidgetService {
  const now = deps.now ?? (() => new Date());

  return {
    async listTokens(userId: string): Promise<WidgetTokenDto[]> {
      const records = await repo.listActiveTokensByUser(userId);
      return records.map(toWidgetTokenDto);
    },

    async createToken(
      userId: string,
      label: string,
    ): Promise<WidgetTokenCreatedDto> {
      const rawToken = `${WIDGET_TOKEN_PREFIX}${generateSessionToken()}`;
      const tokenHash = hashToken(rawToken);
      const record = await repo.createToken({
        userId,
        label,
        tokenHash,
        createdAt: new Date(now().getTime()),
      });

      return widgetTokenCreatedDtoSchema.parse({
        token: toWidgetTokenDto(record),
        rawToken,
      });
    },

    async revokeToken(id: string, userId: string): Promise<boolean> {
      if (!isUuid(id) || !isUuid(userId)) {
        return false;
      }
      return repo.revokeToken(id, userId, new Date(now().getTime()));
    },

    async verifyToken(
      rawToken: string,
    ): Promise<{ tokenId: string; userId: string } | null> {
      if (!rawToken) {
        return null;
      }
      const tokenHash = hashToken(rawToken);
      const record = await repo.findActiveTokenByHash(tokenHash);
      if (!record || record.revokedAt !== null) {
        return null;
      }

      try {
        await repo.touchTokenLastUsed(record.id, new Date(now().getTime()));
      } catch {
        // Best-effort lastUsedAt tracking must not break widget summary reads.
      }

      return { tokenId: record.id, userId: record.userId };
    },

    async getSummary(): Promise<WidgetSummaryDto> {
      const timestamp = new Date(now().getTime());
      const [settings, counters, latestMessage, nextEvent] = await Promise.all([
        deps.showcaseService.getCoupleSettings(),
        deps.showcaseService.listCounters(false, timestamp),
        deps.chatService.getLatestMessagePreview(),
        deps.calendarService.getNextUpcomingEvent(timestamp),
      ]);

      return widgetSummaryDtoSchema.parse({
        coupleSubtitle: settings.publicSubtitle,
        counters: counters.slice(0, MAX_WIDGET_COUNTERS),
        latestMessage,
        nextEvent,
        generatedAt: timestamp.toISOString(),
      });
    },
  };
}
