import { randomUUID } from 'node:crypto';
import type { BudgetTier, CoupleUsername } from '@nos/shared';
import type { StoredUser } from './auth.service.js';
import {
  IdeasForbiddenError,
  IdeasValidationError,
  type CreateIdeaRecordInput,
  type IdeaRecord,
  type IdeasRepository,
  type IdeaUserSummary,
  type ListIdeasFilter,
  type UpdateIdeaRecordInput,
} from './ideas.service.js';
import { isUuid } from './media.service.js';

export interface InMemoryIdeasRepositoryOptions {
  getUsers: () => StoredUser[];
  now?: () => Date;
}

function cloneRecord(record: IdeaRecord): IdeaRecord {
  return {
    ...record,
    tags: [...record.tags],
    createdAt: new Date(record.createdAt.getTime()),
    updatedAt: new Date(record.updatedAt.getTime()),
  };
}

/**
 * Deterministic in-memory IdeasRepository mirroring PostgreSQL secret gift
 * visibility predicates, sorting, UUID checks, and invariant guards.
 */
export function createInMemoryIdeasRepository(
  opts: InMemoryIdeasRepositoryOptions,
): IdeasRepository {
  const now = opts.now ?? (() => new Date());
  const ideasById = new Map<string, IdeaRecord>();

  const findUserById = (id: string): StoredUser | null =>
    opts.getUsers().find((user) => user.id === id) ?? null;

  const isVisibleToViewer = (record: IdeaRecord, viewerUserId: string): boolean =>
    !record.isSecret || record.ownerUserId === viewerUserId;

  const sortRecords = (records: IdeaRecord[]): IdeaRecord[] =>
    records.sort(
      (a, b) =>
        b.updatedAt.getTime() - a.updatedAt.getTime() ||
        a.id.localeCompare(b.id),
    );

  return {
    async listVisibleIdeas(
      viewerUserId: string,
      filter: ListIdeasFilter,
    ): Promise<IdeaRecord[]> {
      if (filter.secretOnly === true && filter.includeSecret === false) {
        return [];
      }

      const matches: IdeaRecord[] = [];
      for (const record of ideasById.values()) {
        if (!isVisibleToViewer(record, viewerUserId)) continue;
        if (filter.includeSecret === false && record.isSecret) continue;
        if (
          filter.secretOnly === true &&
          (!record.isSecret || record.ownerUserId !== viewerUserId)
        ) {
          continue;
        }
        if (filter.category !== undefined && record.category !== filter.category) {
          continue;
        }
        if (filter.status !== undefined && record.status !== filter.status) {
          continue;
        }
        if (
          filter.budgetTier !== undefined &&
          record.budgetTier !== filter.budgetTier
        ) {
          continue;
        }
        if (
          filter.targetUsername !== undefined &&
          record.targetUsername !== filter.targetUsername
        ) {
          continue;
        }
        matches.push(cloneRecord(record));
      }

      return sortRecords(matches);
    },

    async findAccessibleIdeaById(
      id: string,
      viewerUserId: string,
    ): Promise<IdeaRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const record = ideasById.get(id);
      if (!record || !isVisibleToViewer(record, viewerUserId)) {
        return null;
      }
      return cloneRecord(record);
    },

    async createIdea(input: CreateIdeaRecordInput): Promise<IdeaRecord> {
      const owner = findUserById(input.ownerUserId);
      if (!owner) {
        throw new Error('Idea owner not found');
      }
      const target = input.targetUserId ? findUserById(input.targetUserId) : null;
      const timestamp = now();
      const record: IdeaRecord = {
        id: randomUUID(),
        ownerUserId: owner.id,
        ownerUsername: owner.username,
        category: input.category,
        title: input.title,
        notes: input.notes,
        neighborhood: input.neighborhood,
        budgetTier: input.budgetTier,
        tags: [...input.tags],
        url: input.url,
        isSecret: input.isSecret,
        status: 'pending',
        targetUserId: target?.id ?? null,
        targetUsername: target?.username ?? null,
        source: input.source,
        createdAt: new Date(timestamp.getTime()),
        updatedAt: new Date(timestamp.getTime()),
      };
      ideasById.set(record.id, record);
      return cloneRecord(record);
    },

    async updateAccessibleIdea(
      id: string,
      viewerUserId: string,
      patch: UpdateIdeaRecordInput,
    ): Promise<IdeaRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const existing = ideasById.get(id);
      if (!existing || !isVisibleToViewer(existing, viewerUserId)) {
        return null;
      }

      const mergedCategory = patch.category ?? existing.category;
      const mergedIsSecret = patch.isSecret ?? existing.isSecret;
      if (mergedIsSecret && mergedCategory !== 'gift') {
        throw new IdeasValidationError(
          'Modo secreto só é permitido para ideias de presente',
        );
      }
      if (
        mergedIsSecret &&
        !existing.isSecret &&
        existing.ownerUserId !== viewerUserId
      ) {
        throw new IdeasForbiddenError(
          'Apenas quem criou a ideia pode ativar o modo secreto',
        );
      }

      if (patch.category !== undefined) existing.category = patch.category;
      if (patch.title !== undefined) existing.title = patch.title;
      if (patch.notes !== undefined) existing.notes = patch.notes;
      if (patch.neighborhood !== undefined) {
        existing.neighborhood = patch.neighborhood;
      }
      if (patch.budgetTier !== undefined) existing.budgetTier = patch.budgetTier;
      if (patch.tags !== undefined) existing.tags = [...patch.tags];
      if (patch.url !== undefined) existing.url = patch.url;
      if (patch.isSecret !== undefined) existing.isSecret = patch.isSecret;
      if (patch.status !== undefined) existing.status = patch.status;
      if (patch.targetUserId !== undefined) {
        const target = patch.targetUserId
          ? findUserById(patch.targetUserId)
          : null;
        existing.targetUserId = target?.id ?? null;
        existing.targetUsername = target?.username ?? null;
      }
      existing.updatedAt = new Date(now().getTime());

      return cloneRecord(existing);
    },

    async deleteAccessibleIdea(
      id: string,
      viewerUserId: string,
    ): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      const existing = ideasById.get(id);
      if (!existing || !isVisibleToViewer(existing, viewerUserId)) {
        return false;
      }
      ideasById.delete(id);
      return true;
    },

    async listRandomizableIdeas(input: {
      categories: readonly ('date' | 'food')[];
      budgetTier?: BudgetTier;
      onlyPending: boolean;
    }): Promise<IdeaRecord[]> {
      const allowed = new Set<string>(
        input.categories.filter((c) => c === 'date' || c === 'food'),
      );
      if (allowed.size === 0) {
        return [];
      }

      const matches: IdeaRecord[] = [];
      for (const record of ideasById.values()) {
        if (record.isSecret) continue;
        if (!allowed.has(record.category)) continue;
        if (input.onlyPending && record.status !== 'pending') continue;
        if (
          input.budgetTier !== undefined &&
          record.budgetTier !== input.budgetTier
        ) {
          continue;
        }
        matches.push(cloneRecord(record));
      }
      return sortRecords(matches);
    },

    async findUserByUsername(
      username: CoupleUsername,
    ): Promise<IdeaUserSummary | null> {
      const user = opts.getUsers().find((u) => u.username === username);
      if (!user) return null;
      return {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
      };
    },

    async findPartnerUser(
      viewerUserId: string,
    ): Promise<IdeaUserSummary | null> {
      const partner = opts
        .getUsers()
        .filter((u) => u.id !== viewerUserId)
        .sort((a, b) => a.username.localeCompare(b.username))[0];
      if (!partner) return null;
      return {
        id: partner.id,
        username: partner.username,
        displayName: partner.displayName,
      };
    },
  };
}
