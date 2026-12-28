import { randomUUID } from 'node:crypto';
import { isUuid } from './media.service.js';
import type {
  CreateWidgetTokenRecordInput,
  WidgetRepository,
  WidgetTokenRecord,
} from './widget.service.js';

export interface InMemoryWidgetRepositoryOptions {
  now?: () => Date;
}

export interface InMemoryWidgetRepository extends WidgetRepository {
  getStoredTokens(): WidgetTokenRecord[];
}

function cloneRecord(record: WidgetTokenRecord): WidgetTokenRecord {
  return {
    ...record,
    revokedAt: record.revokedAt ? new Date(record.revokedAt.getTime()) : null,
    lastUsedAt: record.lastUsedAt
      ? new Date(record.lastUsedAt.getTime())
      : null,
    createdAt: new Date(record.createdAt.getTime()),
  };
}

/** Deterministic in-memory WidgetRepository for unit and route integration tests. */
export function createInMemoryWidgetRepository(
  options?: InMemoryWidgetRepositoryOptions,
): InMemoryWidgetRepository {
  void options;
  const tokensById = new Map<string, WidgetTokenRecord>();

  return {
    async listActiveTokensByUser(userId: string): Promise<WidgetTokenRecord[]> {
      if (!isUuid(userId)) {
        return [];
      }
      return [...tokensById.values()]
        .filter((token) => token.userId === userId && token.revokedAt === null)
        .sort((a, b) => {
          const diff = b.createdAt.getTime() - a.createdAt.getTime();
          if (diff !== 0) return diff;
          return b.id.localeCompare(a.id);
        })
        .map(cloneRecord);
    },

    async createToken(
      input: CreateWidgetTokenRecordInput,
    ): Promise<WidgetTokenRecord> {
      const record: WidgetTokenRecord = {
        id: randomUUID(),
        userId: input.userId,
        label: input.label,
        tokenHash: input.tokenHash,
        revokedAt: null,
        lastUsedAt: null,
        createdAt: new Date(input.createdAt.getTime()),
      };
      tokensById.set(record.id, record);
      return cloneRecord(record);
    },

    async revokeToken(
      id: string,
      userId: string,
      revokedAt: Date,
    ): Promise<boolean> {
      if (!isUuid(id) || !isUuid(userId)) {
        return false;
      }
      const existing = tokensById.get(id);
      if (
        !existing ||
        existing.userId !== userId ||
        existing.revokedAt !== null
      ) {
        return false;
      }
      existing.revokedAt = new Date(revokedAt.getTime());
      return true;
    },

    async findActiveTokenByHash(
      tokenHash: string,
    ): Promise<WidgetTokenRecord | null> {
      for (const token of tokensById.values()) {
        if (token.tokenHash === tokenHash && token.revokedAt === null) {
          return cloneRecord(token);
        }
      }
      return null;
    },

    async touchTokenLastUsed(id: string, lastUsedAt: Date): Promise<void> {
      const existing = tokensById.get(id);
      if (!existing || existing.revokedAt !== null) {
        return;
      }
      existing.lastUsedAt = new Date(lastUsedAt.getTime());
    },

    getStoredTokens(): WidgetTokenRecord[] {
      return [...tokensById.values()].map(cloneRecord);
    },
  };
}
