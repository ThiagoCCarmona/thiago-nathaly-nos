import {
  usernameSchema,
  type CoupleUsername,
  type CreateTimelineItemInput,
  type MediaAttachment,
  type PublicTimelineItemDto,
  type TimelineItemDto,
  type UpdateTimelineItemInput,
} from '@nos/shared';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { mediaFiles, timelineItems, timelineMedia, users } from '../db/schema.js';
import { isUuid, type MediaRepository } from './media.service.js';

export class TimelineValidationError extends Error {
  readonly statusCode: 400;

  constructor(message: string) {
    super(message);
    this.name = 'TimelineValidationError';
    this.statusCode = 400;
  }
}

export interface CreateTimelineRecordInput {
  authorId: string;
  title: string;
  description: string | null;
  eventDate: string;
  locationName: string | null;
  lat: number | null;
  lng: number | null;
  mediaIds: string[];
  isPublic: boolean;
}

export interface UpdateTimelineRecordInput {
  title?: string;
  description?: string | null;
  eventDate?: string;
  locationName?: string | null;
  lat?: number | null;
  lng?: number | null;
  mediaIds?: string[];
  isPublic?: boolean;
}

export interface TimelineRepository {
  listTimeline(publicOnly?: boolean): Promise<TimelineItemDto[]>;
  findTimelineItemById(id: string): Promise<TimelineItemDto | null>;
  createTimelineItem(input: CreateTimelineRecordInput): Promise<TimelineItemDto>;
  updateTimelineItem(
    id: string,
    input: UpdateTimelineRecordInput,
  ): Promise<TimelineItemDto | null>;
  deleteTimelineItem(id: string): Promise<boolean>;
}

export interface TimelineService {
  listTimeline(): Promise<TimelineItemDto[]>;
  listPublicTimeline(): Promise<PublicTimelineItemDto[]>;
  createTimelineItem(
    authorId: string,
    input: CreateTimelineItemInput,
  ): Promise<TimelineItemDto>;
  updateTimelineItem(
    id: string,
    input: UpdateTimelineItemInput,
  ): Promise<TimelineItemDto | null>;
  deleteTimelineItem(id: string): Promise<boolean>;
}

interface JoinedTimelineRow {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  title: string;
  description: string | null;
  eventDate: string;
  locationName: string | null;
  lat: number | null;
  lng: number | null;
  isPublic: boolean;
  createdAt: Date;
}

function parseCoupleUsername(value: string): CoupleUsername {
  const parsed = usernameSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`Invalid couple username in timeline record: ${value}`);
  }
  return parsed.data;
}

function toPublicTimelineItemDto(item: TimelineItemDto): PublicTimelineItemDto {
  return {
    id: item.id,
    authorDisplayName: item.author.displayName,
    title: item.title,
    description: item.description,
    eventDate: item.eventDate,
    locationName: item.locationName,
    lat: item.lat,
    lng: item.lng,
    media: item.media.map((attachment) => ({
      id: attachment.id,
      url: attachment.url,
      width: attachment.width,
      height: attachment.height,
    })),
    createdAt: item.createdAt,
  };
}

async function validateTimelineMediaIds(
  mediaRepo: Pick<MediaRepository, 'findMediaById'>,
  mediaIds: string[],
): Promise<string[]> {
  const uniqueIds = [...new Set(mediaIds)];
  for (const mediaId of uniqueIds) {
    if (!isUuid(mediaId)) {
      throw new TimelineValidationError('ID de mídia inválido');
    }
    const record = await mediaRepo.findMediaById(mediaId);
    if (!record) {
      throw new TimelineValidationError('Mídia não encontrada');
    }
    if (record.visibilityScope !== 'timeline') {
      throw new TimelineValidationError(
        'Mídia não pertence ao escopo da timeline',
      );
    }
  }
  return uniqueIds;
}

async function hydrateTimelineItems(
  db: AppDatabase,
  rows: JoinedTimelineRow[],
): Promise<TimelineItemDto[]> {
  if (rows.length === 0) {
    return [];
  }

  const itemIds = rows.map((row) => row.id);
  const mediaRows = await db
    .select({
      timelineItemId: timelineMedia.timelineItemId,
      mediaId: mediaFiles.id,
      width: mediaFiles.width,
      height: mediaFiles.height,
    })
    .from(timelineMedia)
    .innerJoin(mediaFiles, eq(timelineMedia.mediaId, mediaFiles.id))
    .where(inArray(timelineMedia.timelineItemId, itemIds))
    .orderBy(asc(timelineMedia.sortOrder), asc(timelineMedia.mediaId));

  const mediaByItem = new Map<string, MediaAttachment[]>();
  for (const row of mediaRows) {
    const list = mediaByItem.get(row.timelineItemId) ?? [];
    list.push({
      id: row.mediaId,
      url: `/api/media/${row.mediaId}`,
      width: row.width,
      height: row.height,
    });
    mediaByItem.set(row.timelineItemId, list);
  }

  return rows.map((row) => ({
    id: row.id,
    author: {
      id: row.authorId,
      username: parseCoupleUsername(row.authorUsername),
      displayName: row.authorDisplayName,
    },
    title: row.title,
    description: row.description,
    eventDate: row.eventDate,
    locationName: row.locationName,
    lat: row.lat,
    lng: row.lng,
    media: mediaByItem.get(row.id) ?? [],
    isPublic: row.isPublic,
    createdAt: row.createdAt.toISOString(),
  }));
}

/** PostgreSQL-backed TimelineRepository powered by Drizzle ORM. */
export function createPgTimelineRepository(
  db: AppDatabase,
): TimelineRepository {
  async function selectItemRowsById(id: string): Promise<JoinedTimelineRow[]> {
    return db
      .select({
        id: timelineItems.id,
        authorId: users.id,
        authorUsername: users.username,
        authorDisplayName: users.displayName,
        title: timelineItems.title,
        description: timelineItems.description,
        eventDate: timelineItems.eventDate,
        locationName: timelineItems.locationName,
        lat: timelineItems.lat,
        lng: timelineItems.lng,
        isPublic: timelineItems.isPublic,
        createdAt: timelineItems.createdAt,
      })
      .from(timelineItems)
      .innerJoin(users, eq(timelineItems.authorId, users.id))
      .where(eq(timelineItems.id, id))
      .limit(1);
  }

  return {
    async listTimeline(publicOnly = false): Promise<TimelineItemDto[]> {
      const baseQuery = db
        .select({
          id: timelineItems.id,
          authorId: users.id,
          authorUsername: users.username,
          authorDisplayName: users.displayName,
          title: timelineItems.title,
          description: timelineItems.description,
          eventDate: timelineItems.eventDate,
          locationName: timelineItems.locationName,
          lat: timelineItems.lat,
          lng: timelineItems.lng,
          isPublic: timelineItems.isPublic,
          createdAt: timelineItems.createdAt,
        })
        .from(timelineItems)
        .innerJoin(users, eq(timelineItems.authorId, users.id));

      const filteredQuery = publicOnly
        ? baseQuery.where(eq(timelineItems.isPublic, true))
        : baseQuery;

      const rows = await filteredQuery.orderBy(
        desc(timelineItems.eventDate),
        desc(timelineItems.createdAt),
        desc(timelineItems.id),
      );
      return hydrateTimelineItems(db, rows);
    },

    async findTimelineItemById(id: string): Promise<TimelineItemDto | null> {
      if (!isUuid(id)) {
        return null;
      }
      const rows = await selectItemRowsById(id);
      const hydrated = await hydrateTimelineItems(db, rows);
      return hydrated[0] ?? null;
    },

    async createTimelineItem(
      input: CreateTimelineRecordInput,
    ): Promise<TimelineItemDto> {
      const createdId = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(timelineItems)
          .values({
            authorId: input.authorId,
            title: input.title,
            description: input.description,
            eventDate: input.eventDate,
            locationName: input.locationName,
            lat: input.lat,
            lng: input.lng,
            isPublic: input.isPublic,
          })
          .returning({ id: timelineItems.id });

        if (!inserted) {
          throw new Error('Failed to create timeline item');
        }

        if (input.mediaIds.length > 0) {
          await tx.insert(timelineMedia).values(
            input.mediaIds.map((mediaId, index) => ({
              timelineItemId: inserted.id,
              mediaId,
              sortOrder: index,
            })),
          );
        }

        return inserted.id;
      });

      const rows = await selectItemRowsById(createdId);
      const hydrated = await hydrateTimelineItems(db, rows);
      if (!hydrated[0]) {
        throw new Error('Failed to load created timeline item');
      }
      return hydrated[0];
    },

    async updateTimelineItem(
      id: string,
      input: UpdateTimelineRecordInput,
    ): Promise<TimelineItemDto | null> {
      if (!isUuid(id)) {
        return null;
      }

      const found = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ id: timelineItems.id })
          .from(timelineItems)
          .where(eq(timelineItems.id, id))
          .for('update');

        if (!existing) {
          return false;
        }

        const updates: Partial<typeof timelineItems.$inferInsert> = {};
        if (input.title !== undefined) updates.title = input.title;
        if (input.description !== undefined)
          updates.description = input.description;
        if (input.eventDate !== undefined) updates.eventDate = input.eventDate;
        if (input.locationName !== undefined)
          updates.locationName = input.locationName;
        if (input.lat !== undefined) updates.lat = input.lat;
        if (input.lng !== undefined) updates.lng = input.lng;
        if (input.isPublic !== undefined) updates.isPublic = input.isPublic;

        if (Object.keys(updates).length > 0) {
          await tx
            .update(timelineItems)
            .set(updates)
            .where(eq(timelineItems.id, id));
        }

        if (input.mediaIds !== undefined) {
          await tx
            .delete(timelineMedia)
            .where(eq(timelineMedia.timelineItemId, id));
          if (input.mediaIds.length > 0) {
            await tx.insert(timelineMedia).values(
              input.mediaIds.map((mediaId, index) => ({
                timelineItemId: id,
                mediaId,
                sortOrder: index,
              })),
            );
          }
        }

        return true;
      });

      if (!found) {
        return null;
      }

      const rows = await selectItemRowsById(id);
      const hydrated = await hydrateTimelineItems(db, rows);
      return hydrated[0] ?? null;
    },

    async deleteTimelineItem(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      const deleted = await db
        .delete(timelineItems)
        .where(eq(timelineItems.id, id))
        .returning({ id: timelineItems.id });
      return deleted.length > 0;
    },
  };
}

/**
 * Creates the couple timeline service enforcing timeline media scope checks,
 * reverse-chronological sorting by eventDate, shared partner editing rights,
 * and strict public DTO projection.
 */
export function createTimelineService(
  repo: TimelineRepository,
  mediaRepo: Pick<MediaRepository, 'findMediaById'>,
): TimelineService {
  return {
    async listTimeline(): Promise<TimelineItemDto[]> {
      return repo.listTimeline(false);
    },

    async listPublicTimeline(): Promise<PublicTimelineItemDto[]> {
      const publicItems = await repo.listTimeline(true);
      return publicItems.map(toPublicTimelineItemDto);
    },

    async createTimelineItem(
      authorId: string,
      input: CreateTimelineItemInput,
    ): Promise<TimelineItemDto> {
      const mediaIds = await validateTimelineMediaIds(mediaRepo, input.mediaIds);
      return repo.createTimelineItem({
        authorId,
        title: input.title,
        description: input.description ?? null,
        eventDate: input.eventDate,
        locationName: input.locationName ?? null,
        lat: input.lat ?? null,
        lng: input.lng ?? null,
        mediaIds,
        isPublic: input.isPublic,
      });
    },

    async updateTimelineItem(
      id: string,
      input: UpdateTimelineItemInput,
    ): Promise<TimelineItemDto | null> {
      if (!isUuid(id)) {
        return null;
      }

      const existing = await repo.findTimelineItemById(id);
      if (!existing) {
        return null;
      }

      const patch: UpdateTimelineRecordInput = {};
      if (input.title !== undefined) patch.title = input.title;
      if (input.description !== undefined) patch.description = input.description;
      if (input.eventDate !== undefined) patch.eventDate = input.eventDate;
      if (input.locationName !== undefined)
        patch.locationName = input.locationName;
      if (input.lat !== undefined) patch.lat = input.lat;
      if (input.lng !== undefined) patch.lng = input.lng;
      if (input.isPublic !== undefined) patch.isPublic = input.isPublic;
      if (input.mediaIds !== undefined) {
        patch.mediaIds = await validateTimelineMediaIds(
          mediaRepo,
          input.mediaIds,
        );
      }

      return repo.updateTimelineItem(id, patch);
    },

    async deleteTimelineItem(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      return repo.deleteTimelineItem(id);
    },
  };
}
