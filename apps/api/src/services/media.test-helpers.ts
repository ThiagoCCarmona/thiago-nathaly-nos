import type { MediaVisibilityScope } from '../db/schema.js';
import {
  isPrivateMediaScope,
  type CreateMediaRecordInput,
  type MediaRecord,
  type MediaRepository,
} from './media.service.js';

export interface InMemoryMediaRepositoryOptions {
  checkPublicLink?: (
    mediaId: string,
    scope: MediaVisibilityScope,
  ) => boolean | Promise<boolean>;
}

export interface InMemoryMediaRepository extends MediaRepository {
  setPublicLink(mediaId: string, isPublic: boolean): void;
  getAll(): MediaRecord[];
}

/**
 * Deterministic in-memory MediaRepository for unit and route integration tests.
 * Supports both manual setPublicLink flips and a live checkPublicLink callback
 * so downstream post/timeline/settings tests verify immediate visibility revocation.
 */
export function createInMemoryMediaRepository(
  opts?: InMemoryMediaRepositoryOptions,
): InMemoryMediaRepository {
  const records = new Map<string, MediaRecord>();
  const publicLinks = new Map<string, boolean>();

  return {
    async createMedia(input: CreateMediaRecordInput): Promise<MediaRecord> {
      const record: MediaRecord = {
        ...input,
        createdAt: new Date(),
      };
      records.set(record.id, record);
      return { ...record, createdAt: new Date(record.createdAt.getTime()) };
    },

    async findMediaById(id: string): Promise<MediaRecord | null> {
      const record = records.get(id);
      return record
        ? { ...record, createdAt: new Date(record.createdAt.getTime()) }
        : null;
    },

    async deleteMedia(id: string): Promise<void> {
      records.delete(id);
      publicLinks.delete(id);
    },

    async isMediaPubliclyAccessible(
      mediaId: string,
      scope: MediaVisibilityScope,
    ): Promise<boolean> {
      if (isPrivateMediaScope(scope)) {
        return false;
      }
      if (publicLinks.has(mediaId)) {
        return Boolean(publicLinks.get(mediaId));
      }
      if (opts?.checkPublicLink) {
        return Boolean(await opts.checkPublicLink(mediaId, scope));
      }
      return false;
    },

    setPublicLink(mediaId: string, isPublic: boolean): void {
      publicLinks.set(mediaId, isPublic);
    },

    getAll(): MediaRecord[] {
      return [...records.values()].map((record) => ({
        ...record,
        createdAt: new Date(record.createdAt.getTime()),
      }));
    },
  };
}
