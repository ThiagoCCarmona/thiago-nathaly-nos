import {
  isSafeHttpUrl,
  usernameSchema,
  type AuthUser,
  type BudgetTier,
  type CoupleUsername,
  type CreateIdeaInput,
  type GeminiIdeaSuggestionDto,
  type GenerateIdeasInput,
  type GroundingSource,
  type IdeaCategory,
  type IdeaDto,
  type IdeaSource,
  type IdeaStatus,
  type RandomizeIdeasInput,
  type UpdateIdeaInput,
} from '@nos/shared';
import { and, asc, desc, eq, inArray, ne, or, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '../db/client.js';
import { coupleEvents, ideas, users } from '../db/schema.js';
import type { GeminiService } from './gemini.service.js';
import { isUuid } from './media.service.js';

const SECRET_GIFT_ONLY_MESSAGE =
  'Modo secreto só é permitido para ideias de presente';
const SECRET_OWNER_ONLY_MESSAGE =
  'Apenas quem criou a ideia pode ativar o modo secreto';
const MISSING_REGION_CITY_MESSAGE =
  'Configure a cidade/região do casal nas configurações antes de gerar sugestões de restaurantes.';

/** Raised when an ideas request violates domain validation rules (HTTP 400). */
export class IdeasValidationError extends Error {
  readonly statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = 'IdeasValidationError';
  }
}

/** Raised when a user attempts a forbidden transition on an accessible idea (HTTP 403). */
export class IdeasForbiddenError extends Error {
  readonly statusCode = 403;

  constructor(message: string) {
    super(message);
    this.name = 'IdeasForbiddenError';
  }
}

export interface IdeaUserSummary {
  id: string;
  username: CoupleUsername;
  displayName: string;
}

export interface IdeaRecord {
  id: string;
  ownerUserId: string;
  ownerUsername: CoupleUsername;
  category: IdeaCategory;
  title: string;
  notes: string | null;
  neighborhood: string | null;
  budgetTier: BudgetTier | null;
  tags: string[];
  url: string | null;
  isSecret: boolean;
  status: IdeaStatus;
  targetUserId: string | null;
  targetUsername: CoupleUsername | null;
  source: IdeaSource;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListIdeasFilter {
  category?: IdeaCategory;
  targetUsername?: CoupleUsername;
  secretOnly?: boolean;
  includeSecret?: boolean;
  status?: IdeaStatus;
  budgetTier?: BudgetTier;
}

export interface CreateIdeaRecordInput {
  ownerUserId: string;
  category: IdeaCategory;
  title: string;
  notes: string | null;
  neighborhood: string | null;
  budgetTier: BudgetTier | null;
  tags: string[];
  url: string | null;
  isSecret: boolean;
  targetUserId: string | null;
  source: IdeaSource;
}

export interface UpdateIdeaRecordInput {
  category?: IdeaCategory;
  title?: string;
  notes?: string | null;
  neighborhood?: string | null;
  budgetTier?: BudgetTier | null;
  tags?: string[];
  url?: string | null;
  isSecret?: boolean;
  status?: IdeaStatus;
  targetUserId?: string | null;
}

export interface RandomizeIdeasResult {
  selected: IdeaDto | null;
  poolCount: number;
}

export interface GenerateIdeasResult {
  category: IdeaCategory;
  suggestions: GeminiIdeaSuggestionDto[];
  groundingSources: GroundingSource[];
  regionCityUsed: string | null;
}

export interface IdeasRepository {
  listVisibleIdeas(
    viewerUserId: string,
    filter: ListIdeasFilter,
  ): Promise<IdeaRecord[]>;
  findAccessibleIdeaById(
    id: string,
    viewerUserId: string,
  ): Promise<IdeaRecord | null>;
  createIdea(input: CreateIdeaRecordInput): Promise<IdeaRecord>;
  updateAccessibleIdea(
    id: string,
    viewerUserId: string,
    patch: UpdateIdeaRecordInput,
  ): Promise<IdeaRecord | null>;
  deleteAccessibleIdea(id: string, viewerUserId: string): Promise<boolean>;
  listRandomizableIdeas(input: {
    categories: readonly ('date' | 'food')[];
    budgetTier?: BudgetTier;
    onlyPending: boolean;
  }): Promise<IdeaRecord[]>;
  findUserByUsername(username: CoupleUsername): Promise<IdeaUserSummary | null>;
  findPartnerUser(viewerUserId: string): Promise<IdeaUserSummary | null>;
}

export interface IdeasServiceDependencies {
  geminiService: Pick<
    GeminiService,
    | 'isConfigured'
    | 'generateFoodSuggestions'
    | 'generateDateSuggestions'
    | 'generateGiftSuggestions'
  >;
  getRegionCity: () => Promise<string | null>;
  randomFn?: () => number;
}

export interface IdeasService {
  listIdeas(viewerUserId: string, filter: ListIdeasFilter): Promise<IdeaDto[]>;
  findAccessibleIdeaById(
    id: string,
    viewerUserId: string,
  ): Promise<IdeaDto | null>;
  createIdea(viewerUser: AuthUser, input: CreateIdeaInput): Promise<IdeaDto>;
  updateIdea(
    id: string,
    viewerUserId: string,
    input: UpdateIdeaInput,
  ): Promise<IdeaDto | null>;
  deleteIdea(id: string, viewerUserId: string): Promise<boolean>;
  randomize(input: RandomizeIdeasInput): Promise<RandomizeIdeasResult>;
  generate(
    viewerUser: AuthUser,
    input: GenerateIdeasInput,
  ): Promise<GenerateIdeasResult>;
}

function toIdeaDto(record: IdeaRecord): IdeaDto {
  const safeUrl =
    record.url !== null && isSafeHttpUrl(record.url) ? record.url : null;
  return {
    id: record.id,
    ownerUserId: record.ownerUserId,
    ownerUsername: record.ownerUsername,
    category: record.category,
    title: record.title,
    notes: record.notes,
    neighborhood: record.neighborhood,
    budgetTier: record.budgetTier,
    tags: [...record.tags],
    url: safeUrl,
    isSecret: record.isSecret,
    status: record.status,
    targetUsername: record.targetUsername,
    source: record.source,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function collectUniqueTags(records: readonly IdeaRecord[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const record of records) {
    for (const tag of record.tags) {
      const trimmed = tag.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

function visibleToViewer(viewerUserId: string): SQL | undefined {
  return or(eq(ideas.isSecret, false), eq(ideas.ownerUserId, viewerUserId));
}

function assertIdeaInvariants(params: {
  mergedCategory: IdeaCategory;
  mergedIsSecret: boolean;
  existingIsSecret: boolean;
  existingOwnerUserId: string;
  viewerUserId: string;
}): void {
  if (params.mergedIsSecret && params.mergedCategory !== 'gift') {
    throw new IdeasValidationError(SECRET_GIFT_ONLY_MESSAGE);
  }
  if (
    params.mergedIsSecret &&
    !params.existingIsSecret &&
    params.existingOwnerUserId !== params.viewerUserId
  ) {
    throw new IdeasForbiddenError(SECRET_OWNER_ONLY_MESSAGE);
  }
}

/** PostgreSQL-backed IdeasRepository with strict SQL-level secret gift isolation. */
export function createPgIdeasRepository(db: AppDatabase): IdeasRepository {
  const ownerUsers = alias(users, 'idea_owner');
  const targetUsers = alias(users, 'idea_target');

  const selectColumns = {
    id: ideas.id,
    ownerUserId: ideas.ownerUserId,
    ownerUsername: ownerUsers.username,
    category: ideas.category,
    title: ideas.title,
    notes: ideas.notes,
    neighborhood: ideas.neighborhood,
    budgetTier: ideas.budgetTier,
    tagsJson: ideas.tagsJson,
    url: ideas.url,
    isSecret: ideas.isSecret,
    status: ideas.status,
    targetUserId: ideas.targetUserId,
    targetUsername: targetUsers.username,
    source: ideas.source,
    createdAt: ideas.createdAt,
    updatedAt: ideas.updatedAt,
  };

  const mapRow = (row: {
    id: string;
    ownerUserId: string;
    ownerUsername: string;
    category: IdeaCategory;
    title: string;
    notes: string | null;
    neighborhood: string | null;
    budgetTier: BudgetTier | null;
    tagsJson: string[];
    url: string | null;
    isSecret: boolean;
    status: IdeaStatus;
    targetUserId: string | null;
    targetUsername: string | null;
    source: IdeaSource;
    createdAt: Date;
    updatedAt: Date;
  }): IdeaRecord => ({
    id: row.id,
    ownerUserId: row.ownerUserId,
    ownerUsername: usernameSchema.parse(row.ownerUsername),
    category: row.category,
    title: row.title,
    notes: row.notes,
    neighborhood: row.neighborhood,
    budgetTier: row.budgetTier,
    tags: Array.isArray(row.tagsJson) ? row.tagsJson : [],
    url: row.url,
    isSecret: row.isSecret,
    status: row.status,
    targetUserId: row.targetUserId,
    targetUsername:
      row.targetUsername !== null
        ? usernameSchema.parse(row.targetUsername)
        : null,
    source: row.source,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });

  const findIdeaJoinedByWhere = async (
    executor: Pick<AppDatabase, 'select'>,
    whereClause: SQL | undefined,
  ): Promise<IdeaRecord | null> => {
    const [row] = await executor
      .select(selectColumns)
      .from(ideas)
      .innerJoin(ownerUsers, eq(ideas.ownerUserId, ownerUsers.id))
      .leftJoin(targetUsers, eq(ideas.targetUserId, targetUsers.id))
      .where(whereClause)
      .limit(1);
    return row ? mapRow(row) : null;
  };

  return {
    async listVisibleIdeas(
      viewerUserId: string,
      filter: ListIdeasFilter,
    ): Promise<IdeaRecord[]> {
      if (filter.secretOnly === true && filter.includeSecret === false) {
        return [];
      }

      const conditions: (SQL | undefined)[] = [visibleToViewer(viewerUserId)];
      if (filter.includeSecret === false) {
        conditions.push(eq(ideas.isSecret, false));
      }
      if (filter.secretOnly === true) {
        conditions.push(
          and(eq(ideas.isSecret, true), eq(ideas.ownerUserId, viewerUserId)),
        );
      }
      if (filter.category !== undefined) {
        conditions.push(eq(ideas.category, filter.category));
      }
      if (filter.status !== undefined) {
        conditions.push(eq(ideas.status, filter.status));
      }
      if (filter.budgetTier !== undefined) {
        conditions.push(eq(ideas.budgetTier, filter.budgetTier));
      }
      if (filter.targetUsername !== undefined) {
        conditions.push(eq(targetUsers.username, filter.targetUsername));
      }

      const rows = await db
        .select(selectColumns)
        .from(ideas)
        .innerJoin(ownerUsers, eq(ideas.ownerUserId, ownerUsers.id))
        .leftJoin(targetUsers, eq(ideas.targetUserId, targetUsers.id))
        .where(and(...conditions))
        .orderBy(desc(ideas.updatedAt), asc(ideas.id));

      return rows.map(mapRow);
    },

    async findAccessibleIdeaById(
      id: string,
      viewerUserId: string,
    ): Promise<IdeaRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      return findIdeaJoinedByWhere(
        db,
        and(eq(ideas.id, id), visibleToViewer(viewerUserId)),
      );
    },

    async createIdea(input: CreateIdeaRecordInput): Promise<IdeaRecord> {
      const [inserted] = await db
        .insert(ideas)
        .values({
          ownerUserId: input.ownerUserId,
          category: input.category,
          title: input.title,
          notes: input.notes,
          neighborhood: input.neighborhood,
          budgetTier: input.budgetTier,
          tagsJson: input.tags,
          url: input.url,
          isSecret: input.isSecret,
          status: 'pending',
          targetUserId: input.targetUserId,
          source: input.source,
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        .returning({ id: ideas.id });

      if (!inserted) {
        throw new Error('Failed to insert idea');
      }

      const created = await findIdeaJoinedByWhere(
        db,
        eq(ideas.id, inserted.id),
      );
      if (!created) {
        throw new Error('Failed to reload created idea');
      }
      return created;
    },

    async updateAccessibleIdea(
      id: string,
      viewerUserId: string,
      patch: UpdateIdeaRecordInput,
    ): Promise<IdeaRecord | null> {
      if (!isUuid(id)) {
        return null;
      }

      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select({
            id: ideas.id,
            ownerUserId: ideas.ownerUserId,
            category: ideas.category,
            isSecret: ideas.isSecret,
          })
          .from(ideas)
          .where(and(eq(ideas.id, id), visibleToViewer(viewerUserId)))
          .for('update');

        if (!existing) {
          return null;
        }

        const mergedCategory = patch.category ?? existing.category;
        const mergedIsSecret = patch.isSecret ?? existing.isSecret;
        assertIdeaInvariants({
          mergedCategory,
          mergedIsSecret,
          existingIsSecret: existing.isSecret,
          existingOwnerUserId: existing.ownerUserId,
          viewerUserId,
        });

        const now = new Date();
        const updates: Partial<typeof ideas.$inferInsert> = {
          updatedAt: now,
        };
        if (patch.category !== undefined) updates.category = patch.category;
        if (patch.title !== undefined) updates.title = patch.title;
        if (patch.notes !== undefined) updates.notes = patch.notes;
        if (patch.neighborhood !== undefined) {
          updates.neighborhood = patch.neighborhood;
        }
        if (patch.budgetTier !== undefined) updates.budgetTier = patch.budgetTier;
        if (patch.tags !== undefined) updates.tagsJson = patch.tags;
        if (patch.url !== undefined) updates.url = patch.url;
        if (patch.isSecret !== undefined) updates.isSecret = patch.isSecret;
        if (patch.status !== undefined) updates.status = patch.status;
        if (patch.targetUserId !== undefined) {
          updates.targetUserId = patch.targetUserId;
        }

        await tx
          .update(ideas)
          .set(updates)
          .where(and(eq(ideas.id, id), visibleToViewer(viewerUserId)));

        if (!existing.isSecret && mergedIsSecret) {
          await tx
            .update(coupleEvents)
            .set({ linkedIdeaId: null, updatedAt: now })
            .where(eq(coupleEvents.linkedIdeaId, id));
        }

        return findIdeaJoinedByWhere(
          tx,
          and(eq(ideas.id, id), visibleToViewer(viewerUserId)),
        );
      });
    },

    async deleteAccessibleIdea(
      id: string,
      viewerUserId: string,
    ): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      const deleted = await db
        .delete(ideas)
        .where(and(eq(ideas.id, id), visibleToViewer(viewerUserId)))
        .returning({ id: ideas.id });
      return deleted.length > 0;
    },

    async listRandomizableIdeas(input: {
      categories: readonly ('date' | 'food')[];
      budgetTier?: BudgetTier;
      onlyPending: boolean;
    }): Promise<IdeaRecord[]> {
      const safeCategories = input.categories.filter(
        (category): category is 'date' | 'food' =>
          category === 'date' || category === 'food',
      );
      if (safeCategories.length === 0) {
        return [];
      }

      const conditions: (SQL | undefined)[] = [
        inArray(ideas.category, safeCategories),
        eq(ideas.isSecret, false),
      ];
      if (input.onlyPending) {
        conditions.push(eq(ideas.status, 'pending'));
      }
      if (input.budgetTier !== undefined) {
        conditions.push(eq(ideas.budgetTier, input.budgetTier));
      }

      const rows = await db
        .select(selectColumns)
        .from(ideas)
        .innerJoin(ownerUsers, eq(ideas.ownerUserId, ownerUsers.id))
        .leftJoin(targetUsers, eq(ideas.targetUserId, targetUsers.id))
        .where(and(...conditions))
        .orderBy(desc(ideas.updatedAt), asc(ideas.id));

      return rows.map(mapRow);
    },

    async findUserByUsername(
      username: CoupleUsername,
    ): Promise<IdeaUserSummary | null> {
      const [row] = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
        })
        .from(users)
        .where(eq(users.username, username))
        .limit(1);
      if (!row) return null;
      return {
        id: row.id,
        username: usernameSchema.parse(row.username),
        displayName: row.displayName,
      };
    },

    async findPartnerUser(
      viewerUserId: string,
    ): Promise<IdeaUserSummary | null> {
      const [row] = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
        })
        .from(users)
        .where(ne(users.id, viewerUserId))
        .orderBy(asc(users.username))
        .limit(1);
      if (!row) return null;
      return {
        id: row.id,
        username: usernameSchema.parse(row.username),
        displayName: row.displayName,
      };
    },
  };
}

/**
 * Creates the Ideas Hub service handling shared date/food ideas, Secret Gift
 * Mode isolation, randomizer selection, and Gemini-backed suggestion generation.
 */
export function createIdeasService(
  repo: IdeasRepository,
  deps: IdeasServiceDependencies,
): IdeasService {
  const randomFn = deps.randomFn ?? (() => Math.random());

  const resolveTargetUserId = async (
    targetUsername: CoupleUsername | null | undefined,
  ): Promise<string | null | undefined> => {
    if (targetUsername === undefined) return undefined;
    if (targetUsername === null) return null;
    const target = await repo.findUserByUsername(targetUsername);
    if (!target) {
      throw new IdeasValidationError('Pessoa destinatária não encontrada');
    }
    return target.id;
  };

  return {
    async listIdeas(
      viewerUserId: string,
      filter: ListIdeasFilter,
    ): Promise<IdeaDto[]> {
      const records = await repo.listVisibleIdeas(viewerUserId, filter);
      return records.map(toIdeaDto);
    },

    async findAccessibleIdeaById(
      id: string,
      viewerUserId: string,
    ): Promise<IdeaDto | null> {
      if (!isUuid(id)) {
        return null;
      }
      const record = await repo.findAccessibleIdeaById(id, viewerUserId);
      return record ? toIdeaDto(record) : null;
    },

    async createIdea(
      viewerUser: AuthUser,
      input: CreateIdeaInput,
    ): Promise<IdeaDto> {
      if (input.isSecret && input.category !== 'gift') {
        throw new IdeasValidationError(SECRET_GIFT_ONLY_MESSAGE);
      }

      const targetUserId = await resolveTargetUserId(input.targetUsername);
      const created = await repo.createIdea({
        ownerUserId: viewerUser.id,
        category: input.category,
        title: input.title,
        notes: input.notes ?? null,
        neighborhood: input.neighborhood ?? null,
        budgetTier: input.budgetTier ?? null,
        tags: input.tags,
        url: input.url ?? null,
        isSecret: input.isSecret,
        targetUserId: targetUserId ?? null,
        source: input.source,
      });

      return toIdeaDto(created);
    },

    async updateIdea(
      id: string,
      viewerUserId: string,
      input: UpdateIdeaInput,
    ): Promise<IdeaDto | null> {
      if (!isUuid(id)) {
        return null;
      }

      const existing = await repo.findAccessibleIdeaById(id, viewerUserId);
      if (!existing) {
        return null;
      }

      const mergedCategory = input.category ?? existing.category;
      const mergedIsSecret = input.isSecret ?? existing.isSecret;
      assertIdeaInvariants({
        mergedCategory,
        mergedIsSecret,
        existingIsSecret: existing.isSecret,
        existingOwnerUserId: existing.ownerUserId,
        viewerUserId,
      });

      const resolvedTargetUserId = await resolveTargetUserId(
        input.targetUsername,
      );
      const patch: UpdateIdeaRecordInput = {};
      if (input.category !== undefined) patch.category = input.category;
      if (input.title !== undefined) patch.title = input.title;
      if (input.notes !== undefined) patch.notes = input.notes;
      if (input.neighborhood !== undefined) {
        patch.neighborhood = input.neighborhood;
      }
      if (input.budgetTier !== undefined) patch.budgetTier = input.budgetTier;
      if (input.tags !== undefined) patch.tags = input.tags;
      if (input.url !== undefined) patch.url = input.url;
      if (input.isSecret !== undefined) patch.isSecret = input.isSecret;
      if (input.status !== undefined) patch.status = input.status;
      if (resolvedTargetUserId !== undefined) {
        patch.targetUserId = resolvedTargetUserId;
      }

      const updated = await repo.updateAccessibleIdea(id, viewerUserId, patch);
      return updated ? toIdeaDto(updated) : null;
    },

    async deleteIdea(id: string, viewerUserId: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      return repo.deleteAccessibleIdea(id, viewerUserId);
    },

    async randomize(input: RandomizeIdeasInput): Promise<RandomizeIdeasResult> {
      const pool = await repo.listRandomizableIdeas({
        categories: input.categories,
        budgetTier: input.budgetTier,
        onlyPending: input.onlyPending,
      });
      const poolCount = pool.length;
      if (poolCount === 0) {
        return { selected: null, poolCount: 0 };
      }

      const candidates =
        input.excludeId && poolCount > 1
          ? pool.filter((idea) => idea.id !== input.excludeId)
          : pool;
      const selectable = candidates.length > 0 ? candidates : pool;
      const bounded = Math.max(0, Math.min(0.9999999999, randomFn()));
      const picked = selectable[Math.floor(bounded * selectable.length)];

      return {
        selected: picked ? toIdeaDto(picked) : null,
        poolCount,
      };
    },

    async generate(
      viewerUser: AuthUser,
      input: GenerateIdeasInput,
    ): Promise<GenerateIdeasResult> {
      if (input.category === 'food') {
        const regionCity = (await deps.getRegionCity())?.trim() || null;
        if (!regionCity) {
          throw new IdeasValidationError(MISSING_REGION_CITY_MESSAGE);
        }

        const existingFood = (
          await repo.listVisibleIdeas(viewerUser.id, {
            category: 'food',
            includeSecret: false,
          })
        ).filter((idea) => !idea.isSecret);

        const result = await deps.geminiService.generateFoodSuggestions({
          regionCity,
          existingTitles: existingFood.map((idea) => idea.title),
          existingTags: collectUniqueTags(existingFood),
          cuisine: input.cuisine,
          budgetTier: input.budgetTier,
          occasion: input.occasion,
        });

        return {
          category: 'food',
          suggestions: result.suggestions,
          groundingSources: result.groundingSources,
          regionCityUsed: regionCity,
        };
      }

      if (input.category === 'date') {
        const existingDates = (
          await repo.listVisibleIdeas(viewerUser.id, {
            category: 'date',
            includeSecret: false,
          })
        ).filter((idea) => !idea.isSecret);

        const suggestions = await deps.geminiService.generateDateSuggestions({
          existingTitles: existingDates.map((idea) => idea.title),
          existingTags: collectUniqueTags(existingDates),
          mood: input.mood,
          budgetTier: input.budgetTier,
          setting: input.setting,
          occasion: input.occasion,
        });

        return {
          category: 'date',
          suggestions,
          groundingSources: [],
          regionCityUsed: null,
        };
      }

      const target = input.targetUsername
        ? await repo.findUserByUsername(input.targetUsername)
        : await repo.findPartnerUser(viewerUser.id);
      if (!target) {
        throw new IdeasValidationError(
          'Pessoa destinatária não encontrada para sugestões de presente',
        );
      }

      // Strictly exclude all secret ideas (from either partner) from Gemini prompts.
      const nonSecretIdeas = (
        await repo.listVisibleIdeas(viewerUser.id, { includeSecret: false })
      ).filter((idea) => !idea.isSecret);

      const targetPublicGifts = nonSecretIdeas.filter(
        (idea) =>
          idea.category === 'gift' &&
          (idea.targetUsername === target.username ||
            (idea.targetUsername === null &&
              idea.ownerUsername === target.username)),
      );
      const sharedLifestyleIdeas = nonSecretIdeas.filter(
        (idea) => idea.category === 'date' || idea.category === 'food',
      );

      const suggestions = await deps.geminiService.generateGiftSuggestions({
        targetDisplayName: target.displayName,
        targetWishlistTitles: targetPublicGifts.map((idea) => idea.title),
        sharedLikesTags: collectUniqueTags([
          ...targetPublicGifts,
          ...sharedLifestyleIdeas,
        ]),
        occasion: input.occasion,
        budgetTier: input.budgetTier,
        style: input.style,
      });

      return {
        category: 'gift',
        suggestions,
        groundingSources: [],
        regionCityUsed: null,
      };
    },
  };
}
