import {
  computeCounterDays,
  publicShowcaseDtoSchema,
  type AccentColor,
  type CounterDto,
  type CounterMode,
  type CoupleSettingsDto,
  type CreateCounterInput,
  type PublicShowcaseDto,
  type UpdateCounterInput,
  type UpdateCoupleSettingsInput,
} from '@nos/shared';
import { asc, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { counters, coupleSettings } from '../db/schema.js';
import { isUuid, type MediaRepository } from './media.service.js';
import type { PostsService } from './posts.service.js';
import type { TimelineService } from './timeline.service.js';

export class ShowcaseValidationError extends Error {
  readonly statusCode: 400;

  constructor(message: string) {
    super(message);
    this.name = 'ShowcaseValidationError';
    this.statusCode = 400;
  }
}

export interface CoupleSettingsRecord {
  publicCoverMediaId: string | null;
  publicSubtitle: string | null;
  regionCity: string | null;
}

export interface CounterRecord {
  id: string;
  title: string;
  mode: CounterMode;
  referenceDate: string;
  accentColor: AccentColor;
  isPublic: boolean;
  showInCalendar: boolean;
  sortOrder: number;
  updatedAt: Date;
}

export interface CreateCounterRecordInput {
  title: string;
  mode: CounterMode;
  referenceDate: string;
  accentColor: AccentColor;
  isPublic: boolean;
  showInCalendar: boolean;
  sortOrder: number;
}

export interface UpdateCounterRecordInput {
  title?: string;
  mode?: CounterMode;
  referenceDate?: string;
  accentColor?: AccentColor;
  isPublic?: boolean;
  showInCalendar?: boolean;
  sortOrder?: number;
}

export type ResetCounterResult =
  | { status: 'updated'; counter: CounterRecord }
  | { status: 'not_found' }
  | { status: 'wrong_mode' };

export interface ShowcaseRepository {
  getCoupleSettings(): Promise<CoupleSettingsRecord>;
  updateCoupleSettings(
    input: UpdateCoupleSettingsInput,
  ): Promise<CoupleSettingsRecord>;
  listCounters(onlyPublic: boolean): Promise<CounterRecord[]>;
  findCounterById(id: string): Promise<CounterRecord | null>;
  createCounter(input: CreateCounterRecordInput): Promise<CounterRecord>;
  updateCounter(
    id: string,
    input: UpdateCounterRecordInput,
  ): Promise<CounterRecord | null>;
  resetCounter(id: string, referenceDate: string): Promise<ResetCounterResult>;
  deleteCounter(id: string): Promise<boolean>;
}

export interface ShowcaseServiceDependencies {
  mediaRepo: Pick<MediaRepository, 'findMediaById'>;
  postsService: Pick<PostsService, 'listPublicPosts'>;
  timelineService: Pick<TimelineService, 'listPublicTimeline'>;
}

export interface ShowcaseService {
  getCoupleSettings(): Promise<CoupleSettingsDto>;
  updateCoupleSettings(
    input: UpdateCoupleSettingsInput,
  ): Promise<CoupleSettingsDto>;
  listCounters(onlyPublic: boolean, now?: Date): Promise<CounterDto[]>;
  createCounter(input: CreateCounterInput, now?: Date): Promise<CounterDto>;
  updateCounter(
    id: string,
    input: UpdateCounterInput,
    now?: Date,
  ): Promise<CounterDto | null>;
  resetCounter(id: string, now?: Date): Promise<CounterDto | null>;
  deleteCounter(id: string): Promise<boolean>;
  getPublicShowcase(
    voterKey: string | null,
    now?: Date,
  ): Promise<PublicShowcaseDto>;
}

function formatUtcIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function toCoupleSettingsDto(record: CoupleSettingsRecord): CoupleSettingsDto {
  return {
    publicCoverMediaId: record.publicCoverMediaId,
    publicCoverUrl: record.publicCoverMediaId
      ? `/api/media/${record.publicCoverMediaId}`
      : null,
    publicSubtitle: record.publicSubtitle,
    regionCity: record.regionCity,
  };
}

function toCounterDto(record: CounterRecord, now: Date): CounterDto {
  return {
    id: record.id,
    title: record.title,
    mode: record.mode,
    referenceDate: record.referenceDate,
    accentColor: record.accentColor,
    isPublic: record.isPublic,
    showInCalendar: record.showInCalendar,
    sortOrder: record.sortOrder,
    days: computeCounterDays(record.mode, record.referenceDate, now),
    updatedAt: record.updatedAt.toISOString(),
  };
}

async function validatePublicCoverMediaId(
  mediaRepo: Pick<MediaRepository, 'findMediaById'>,
  mediaId: string,
): Promise<void> {
  if (!isUuid(mediaId)) {
    throw new ShowcaseValidationError('ID de mídia de capa inválido');
  }
  const record = await mediaRepo.findMediaById(mediaId);
  if (!record) {
    throw new ShowcaseValidationError('Mídia de capa não encontrada');
  }
  if (record.visibilityScope !== 'public_cover') {
    throw new ShowcaseValidationError(
      'Mídia de capa deve pertencer ao escopo public_cover',
    );
  }
}

/** PostgreSQL-backed ShowcaseRepository powered by Drizzle ORM. */
export function createPgShowcaseRepository(db: AppDatabase): ShowcaseRepository {
  return {
    async getCoupleSettings(): Promise<CoupleSettingsRecord> {
      const [row] = await db
        .select({
          publicCoverMediaId: coupleSettings.publicCoverMediaId,
          publicSubtitle: coupleSettings.publicSubtitle,
          regionCity: coupleSettings.regionCity,
        })
        .from(coupleSettings)
        .where(eq(coupleSettings.id, 1))
        .limit(1);

      return (
        row ?? {
          publicCoverMediaId: null,
          publicSubtitle: null,
          regionCity: null,
        }
      );
    },

    async updateCoupleSettings(
      input: UpdateCoupleSettingsInput,
    ): Promise<CoupleSettingsRecord> {
      const patch: Partial<typeof coupleSettings.$inferInsert> = {};
      if (input.publicCoverMediaId !== undefined) {
        patch.publicCoverMediaId = input.publicCoverMediaId;
      }
      if (input.publicSubtitle !== undefined) {
        patch.publicSubtitle = input.publicSubtitle;
      }
      if (input.regionCity !== undefined) {
        patch.regionCity = input.regionCity;
      }

      if (Object.keys(patch).length === 0) {
        return this.getCoupleSettings();
      }

      const now = new Date();
      const [row] = await db
        .insert(coupleSettings)
        .values({
          id: 1,
          ...patch,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: coupleSettings.id,
          set: {
            ...patch,
            updatedAt: now,
          },
        })
        .returning({
          publicCoverMediaId: coupleSettings.publicCoverMediaId,
          publicSubtitle: coupleSettings.publicSubtitle,
          regionCity: coupleSettings.regionCity,
        });

      if (!row) {
        throw new Error('Failed to update couple settings');
      }
      return row;
    },

    async listCounters(onlyPublic: boolean): Promise<CounterRecord[]> {
      const baseQuery = db
        .select({
          id: counters.id,
          title: counters.title,
          mode: counters.mode,
          referenceDate: counters.referenceDate,
          accentColor: counters.accentColor,
          isPublic: counters.isPublic,
          showInCalendar: counters.showInCalendar,
          sortOrder: counters.sortOrder,
          updatedAt: counters.updatedAt,
        })
        .from(counters);

      const filteredQuery = onlyPublic
        ? baseQuery.where(eq(counters.isPublic, true))
        : baseQuery;

      return filteredQuery.orderBy(
        asc(counters.sortOrder),
        asc(counters.title),
        asc(counters.id),
      );
    },

    async findCounterById(id: string): Promise<CounterRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const [row] = await db
        .select({
          id: counters.id,
          title: counters.title,
          mode: counters.mode,
          referenceDate: counters.referenceDate,
          accentColor: counters.accentColor,
          isPublic: counters.isPublic,
          showInCalendar: counters.showInCalendar,
          sortOrder: counters.sortOrder,
          updatedAt: counters.updatedAt,
        })
        .from(counters)
        .where(eq(counters.id, id))
        .limit(1);

      return row ?? null;
    },

    async createCounter(input: CreateCounterRecordInput): Promise<CounterRecord> {
      const [row] = await db
        .insert(counters)
        .values({
          title: input.title,
          mode: input.mode,
          referenceDate: input.referenceDate,
          accentColor: input.accentColor,
          isPublic: input.isPublic,
          showInCalendar: input.showInCalendar,
          sortOrder: input.sortOrder,
          updatedAt: new Date(),
        })
        .returning({
          id: counters.id,
          title: counters.title,
          mode: counters.mode,
          referenceDate: counters.referenceDate,
          accentColor: counters.accentColor,
          isPublic: counters.isPublic,
          showInCalendar: counters.showInCalendar,
          sortOrder: counters.sortOrder,
          updatedAt: counters.updatedAt,
        });

      if (!row) {
        throw new Error('Failed to create counter');
      }
      return row;
    },

    async updateCounter(
      id: string,
      input: UpdateCounterRecordInput,
    ): Promise<CounterRecord | null> {
      if (!isUuid(id)) {
        return null;
      }

      const updates: Partial<typeof counters.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (input.title !== undefined) updates.title = input.title;
      if (input.mode !== undefined) updates.mode = input.mode;
      if (input.referenceDate !== undefined) {
        updates.referenceDate = input.referenceDate;
      }
      if (input.accentColor !== undefined) {
        updates.accentColor = input.accentColor;
      }
      if (input.isPublic !== undefined) updates.isPublic = input.isPublic;
      if (input.showInCalendar !== undefined) {
        updates.showInCalendar = input.showInCalendar;
      }
      if (input.sortOrder !== undefined) updates.sortOrder = input.sortOrder;

      const [row] = await db
        .update(counters)
        .set(updates)
        .where(eq(counters.id, id))
        .returning({
          id: counters.id,
          title: counters.title,
          mode: counters.mode,
          referenceDate: counters.referenceDate,
          accentColor: counters.accentColor,
          isPublic: counters.isPublic,
          showInCalendar: counters.showInCalendar,
          sortOrder: counters.sortOrder,
          updatedAt: counters.updatedAt,
        });

      return row ?? null;
    },

    async resetCounter(
      id: string,
      referenceDate: string,
    ): Promise<ResetCounterResult> {
      if (!isUuid(id)) {
        return { status: 'not_found' };
      }

      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ id: counters.id, mode: counters.mode })
          .from(counters)
          .where(eq(counters.id, id))
          .for('update');

        if (!existing) {
          return { status: 'not_found' };
        }
        if (existing.mode !== 'since_reset') {
          return { status: 'wrong_mode' };
        }

        const [updated] = await tx
          .update(counters)
          .set({ referenceDate, updatedAt: new Date() })
          .where(eq(counters.id, id))
          .returning({
            id: counters.id,
            title: counters.title,
            mode: counters.mode,
            referenceDate: counters.referenceDate,
            accentColor: counters.accentColor,
            isPublic: counters.isPublic,
            showInCalendar: counters.showInCalendar,
            sortOrder: counters.sortOrder,
            updatedAt: counters.updatedAt,
          });

        if (!updated) {
          return { status: 'not_found' };
        }
        return { status: 'updated', counter: updated };
      });
    },

    async deleteCounter(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      const deleted = await db
        .delete(counters)
        .where(eq(counters.id, id))
        .returning({ id: counters.id });
      return deleted.length > 0;
    },
  };
}

/**
 * Creates the showcase, couple settings, and romantic counters service.
 * Enforces `public_cover` scope validation, `since_reset`-only resets,
 * and strict zero-avatar `PublicShowcaseDto` assembly.
 */
export function createShowcaseService(
  repo: ShowcaseRepository,
  deps: ShowcaseServiceDependencies,
): ShowcaseService {
  return {
    async getCoupleSettings(): Promise<CoupleSettingsDto> {
      const record = await repo.getCoupleSettings();
      return toCoupleSettingsDto(record);
    },

    async updateCoupleSettings(
      input: UpdateCoupleSettingsInput,
    ): Promise<CoupleSettingsDto> {
      if (
        input.publicCoverMediaId !== undefined &&
        input.publicCoverMediaId !== null
      ) {
        await validatePublicCoverMediaId(
          deps.mediaRepo,
          input.publicCoverMediaId,
        );
      }

      const patch: UpdateCoupleSettingsInput = {};
      if (input.publicCoverMediaId !== undefined) {
        patch.publicCoverMediaId = input.publicCoverMediaId;
      }
      if (input.publicSubtitle !== undefined) {
        patch.publicSubtitle = input.publicSubtitle;
      }
      if (input.regionCity !== undefined) {
        patch.regionCity = input.regionCity;
      }

      const updated = await repo.updateCoupleSettings(patch);
      return toCoupleSettingsDto(updated);
    },

    async listCounters(
      onlyPublic: boolean,
      now: Date = new Date(),
    ): Promise<CounterDto[]> {
      const records = await repo.listCounters(onlyPublic);
      return records.map((record) => toCounterDto(record, now));
    },

    async createCounter(
      input: CreateCounterInput,
      now: Date = new Date(),
    ): Promise<CounterDto> {
      const created = await repo.createCounter({
        title: input.title,
        mode: input.mode,
        referenceDate: input.referenceDate,
        accentColor: input.accentColor,
        isPublic: input.isPublic,
        showInCalendar: input.showInCalendar,
        sortOrder: input.sortOrder,
      });
      return toCounterDto(created, now);
    },

    async updateCounter(
      id: string,
      input: UpdateCounterInput,
      now: Date = new Date(),
    ): Promise<CounterDto | null> {
      if (!isUuid(id)) {
        return null;
      }

      const patch: UpdateCounterRecordInput = {};
      if (input.title !== undefined) patch.title = input.title;
      if (input.mode !== undefined) patch.mode = input.mode;
      if (input.referenceDate !== undefined) {
        patch.referenceDate = input.referenceDate;
      }
      if (input.accentColor !== undefined) {
        patch.accentColor = input.accentColor;
      }
      if (input.isPublic !== undefined) patch.isPublic = input.isPublic;
      if (input.showInCalendar !== undefined) {
        patch.showInCalendar = input.showInCalendar;
      }
      if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;

      const updated = await repo.updateCounter(id, patch);
      return updated ? toCounterDto(updated, now) : null;
    },

    async resetCounter(
      id: string,
      now: Date = new Date(),
    ): Promise<CounterDto | null> {
      if (!isUuid(id)) {
        return null;
      }

      const result = await repo.resetCounter(id, formatUtcIsoDate(now));
      if (result.status === 'not_found') {
        return null;
      }
      if (result.status === 'wrong_mode') {
        throw new ShowcaseValidationError(
          'Apenas contadores do tipo since_reset podem ser zerados',
        );
      }
      return toCounterDto(result.counter, now);
    },

    async deleteCounter(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      return repo.deleteCounter(id);
    },

    async getPublicShowcase(
      voterKey: string | null,
      now: Date = new Date(),
    ): Promise<PublicShowcaseDto> {
      const [settings, publicCounters, publicPosts, publicTimeline] =
        await Promise.all([
          this.getCoupleSettings(),
          this.listCounters(true, now),
          deps.postsService.listPublicPosts(voterKey),
          deps.timelineService.listPublicTimeline(),
        ]);

      return publicShowcaseDtoSchema.parse({
        publicCoverUrl: settings.publicCoverUrl,
        publicSubtitle: settings.publicSubtitle,
        counters: publicCounters,
        posts: publicPosts,
        timeline: publicTimeline,
      });
    },
  };
}
