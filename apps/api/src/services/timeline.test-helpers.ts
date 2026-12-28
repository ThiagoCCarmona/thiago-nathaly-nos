import { randomUUID } from 'node:crypto';
import type {
  CoupleUsername,
  MediaAttachment,
  TimelineItemDto,
} from '@nos/shared';
import { isUuid, type MediaRepository } from './media.service.js';
import type {
  CreateTimelineRecordInput,
  TimelineRepository,
  UpdateTimelineRecordInput,
} from './timeline.service.js';

export interface InMemoryTimelineUser {
  id: string;
  username: CoupleUsername;
  displayName: string;
}

export interface InMemoryTimelineRepositoryOptions {
  getUsers: () => ReadonlyArray<InMemoryTimelineUser>;
  mediaRepo: Pick<MediaRepository, 'findMediaById'>;
  now?: () => Date;
}

export interface InMemoryTimelineRepository extends TimelineRepository {
  isMediaPubliclyLinked(mediaId: string): boolean;
}

interface StoredTimelineItem {
  id: string;
  authorId: string;
  title: string;
  description: string | null;
  eventDate: string;
  locationName: string | null;
  lat: number | null;
  lng: number | null;
  mediaIds: string[];
  isPublic: boolean;
  createdAt: Date;
}

/**
 * Deterministic in-memory TimelineRepository for route and showcase tests.
 * Shares the same persistence and live-link contract as createPgTimelineRepository.
 */
export function createInMemoryTimelineRepository(
  opts: InMemoryTimelineRepositoryOptions,
): InMemoryTimelineRepository {
  const now = opts.now ?? (() => new Date());
  const itemsById = new Map<string, StoredTimelineItem>();

  function requireAuthor(authorId: string): InMemoryTimelineUser {
    const user = opts.getUsers().find((candidate) => candidate.id === authorId);
    if (!user) {
      throw new Error(`Author not found in in-memory users: ${authorId}`);
    }
    return user;
  }

  async function toTimelineItemDto(
    stored: StoredTimelineItem,
  ): Promise<TimelineItemDto> {
    const author = requireAuthor(stored.authorId);
    const media: MediaAttachment[] = [];
    for (const mediaId of stored.mediaIds) {
      const record = await opts.mediaRepo.findMediaById(mediaId);
      if (record) {
        media.push({
          id: record.id,
          url: `/api/media/${record.id}`,
          width: record.width,
          height: record.height,
        });
      }
    }

    return {
      id: stored.id,
      author: {
        id: author.id,
        username: author.username,
        displayName: author.displayName,
      },
      title: stored.title,
      description: stored.description,
      eventDate: stored.eventDate,
      locationName: stored.locationName,
      lat: stored.lat,
      lng: stored.lng,
      media,
      isPublic: stored.isPublic,
      createdAt: stored.createdAt.toISOString(),
    };
  }

  return {
    async listTimeline(publicOnly = false): Promise<TimelineItemDto[]> {
      const sorted = [...itemsById.values()]
        .filter((item) => (publicOnly ? item.isPublic : true))
        .sort((a, b) => {
          const dateDiff = b.eventDate.localeCompare(a.eventDate);
          if (dateDiff !== 0) return dateDiff;
          const timeDiff = b.createdAt.getTime() - a.createdAt.getTime();
          if (timeDiff !== 0) return timeDiff;
          return b.id.localeCompare(a.id);
        });

      return Promise.all(sorted.map((item) => toTimelineItemDto(item)));
    },

    async findTimelineItemById(id: string): Promise<TimelineItemDto | null> {
      if (!isUuid(id)) {
        return null;
      }
      const item = itemsById.get(id);
      return item ? toTimelineItemDto(item) : null;
    },

    async createTimelineItem(
      input: CreateTimelineRecordInput,
    ): Promise<TimelineItemDto> {
      const item: StoredTimelineItem = {
        id: randomUUID(),
        authorId: input.authorId,
        title: input.title,
        description: input.description,
        eventDate: input.eventDate,
        locationName: input.locationName,
        lat: input.lat,
        lng: input.lng,
        mediaIds: [...input.mediaIds],
        isPublic: input.isPublic,
        createdAt: new Date(now().getTime()),
      };
      itemsById.set(item.id, item);
      return toTimelineItemDto(item);
    },

    async updateTimelineItem(
      id: string,
      input: UpdateTimelineRecordInput,
    ): Promise<TimelineItemDto | null> {
      if (!isUuid(id)) {
        return null;
      }
      const item = itemsById.get(id);
      if (!item) {
        return null;
      }
      if (input.title !== undefined) item.title = input.title;
      if (input.description !== undefined) item.description = input.description;
      if (input.eventDate !== undefined) item.eventDate = input.eventDate;
      if (input.locationName !== undefined)
        item.locationName = input.locationName;
      if (input.lat !== undefined) item.lat = input.lat;
      if (input.lng !== undefined) item.lng = input.lng;
      if (input.mediaIds !== undefined) item.mediaIds = [...input.mediaIds];
      if (input.isPublic !== undefined) item.isPublic = input.isPublic;
      return toTimelineItemDto(item);
    },

    async deleteTimelineItem(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      return itemsById.delete(id);
    },

    isMediaPubliclyLinked(mediaId: string): boolean {
      for (const item of itemsById.values()) {
        if (item.isPublic && item.mediaIds.includes(mediaId)) {
          return true;
        }
      }
      return false;
    },
  };
}
