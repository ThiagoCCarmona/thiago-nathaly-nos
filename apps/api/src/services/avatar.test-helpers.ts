import { randomUUID } from 'node:crypto';
import {
  COUPLE_USERNAMES,
  type CoupleUsername,
  type PresetAvatarFrame,
} from '@nos/shared';
import type {
  AvatarFrameRecord,
  AvatarRepository,
  CreateAvatarFrameRecordInput,
  DeleteCustomFrameResult,
  PartnerAvatarRecord,
  UpdateAvatarFrameRecordInput,
  UpdateCustomFrameResult,
  UpdatePartnerAvatarRecordInput,
  UpdatePartnerAvatarResult,
} from './avatar.service.js';
import { isUuid } from './media.service.js';

const COUPLE_DISPLAY_NAMES: Record<CoupleUsername, string> = {
  thiago: 'Thiago',
  nathaly: 'Nathaly',
};

export interface InMemoryAvatarUser {
  id: string;
  username: CoupleUsername;
  displayName: string;
}

export interface InMemoryAvatarRepositoryOptions {
  getUsers: () => InMemoryAvatarUser[];
  now?: () => Date;
}

function cloneFrame(record: AvatarFrameRecord): AvatarFrameRecord {
  return {
    ...record,
    config: { ...record.config },
    createdAt: new Date(record.createdAt.getTime()),
  };
}

/**
 * Deterministic in-memory AvatarRepository for unit and route integration tests.
 * Shares preset protection, idempotent seeding, sorting, and transactional
 * activeFrame clearing contracts with createPgAvatarRepository.
 */
export function createInMemoryAvatarRepository(
  opts: InMemoryAvatarRepositoryOptions,
): AvatarRepository {
  const now = opts.now ?? (() => new Date());
  const framesById = new Map<string, AvatarFrameRecord>();
  const avatarMediaByUser = new Map<CoupleUsername, string | null>();
  const activeFrameByUser = new Map<CoupleUsername, string | null>();

  function buildProfile(username: CoupleUsername): PartnerAvatarRecord {
    const user = opts.getUsers().find((item) => item.username === username);
    const activeFrameId = activeFrameByUser.get(username) ?? null;
    const activeFrame = activeFrameId
      ? framesById.get(activeFrameId) ?? null
      : null;

    return {
      username,
      displayName: user?.displayName ?? COUPLE_DISPLAY_NAMES[username],
      avatarMediaId: avatarMediaByUser.get(username) ?? null,
      activeFrame: activeFrame ? cloneFrame(activeFrame) : null,
    };
  }

  return {
    async seedPresetFrames(
      presets: readonly PresetAvatarFrame[],
    ): Promise<void> {
      const seedTime = new Date(now().getTime());
      for (const preset of presets) {
        if (framesById.has(preset.id)) {
          continue;
        }
        framesById.set(preset.id, {
          id: preset.id,
          name: preset.name,
          isPreset: true,
          config: { ...preset.config },
          overlayMediaId: null,
          createdBy: null,
          createdAt: new Date(seedTime.getTime()),
        });
      }
    },

    async listPartnerProfiles(): Promise<PartnerAvatarRecord[]> {
      return COUPLE_USERNAMES.map((username) => buildProfile(username));
    },

    async updatePartnerAvatar(
      targetUsername: CoupleUsername,
      input: UpdatePartnerAvatarRecordInput,
    ): Promise<UpdatePartnerAvatarResult> {
      if (input.activeFrameId !== undefined && input.activeFrameId !== null) {
        if (!isUuid(input.activeFrameId) || !framesById.has(input.activeFrameId)) {
          return { status: 'frame_not_found' };
        }
      }

      const user = opts
        .getUsers()
        .find((item) => item.username === targetUsername);
      if (!user) {
        return { status: 'user_not_found' };
      }

      if (input.avatarMediaId !== undefined) {
        avatarMediaByUser.set(targetUsername, input.avatarMediaId);
      }
      if (input.activeFrameId !== undefined) {
        activeFrameByUser.set(targetUsername, input.activeFrameId);
      }

      return { status: 'updated', profile: buildProfile(targetUsername) };
    },

    async listFrames(): Promise<AvatarFrameRecord[]> {
      return [...framesById.values()]
        .sort((a, b) => {
          if (a.isPreset !== b.isPreset) {
            return a.isPreset ? -1 : 1;
          }
          const timeDiff = a.createdAt.getTime() - b.createdAt.getTime();
          if (timeDiff !== 0) {
            return timeDiff;
          }
          return a.id.localeCompare(b.id);
        })
        .map(cloneFrame);
    },

    async findFrameById(id: string): Promise<AvatarFrameRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const frame = framesById.get(id);
      return frame ? cloneFrame(frame) : null;
    },

    async createFrame(
      input: CreateAvatarFrameRecordInput,
    ): Promise<AvatarFrameRecord> {
      const record: AvatarFrameRecord = {
        id: randomUUID(),
        name: input.name,
        isPreset: input.isPreset,
        config: { ...input.config },
        overlayMediaId: input.overlayMediaId,
        createdBy: input.createdBy,
        createdAt: new Date(now().getTime()),
      };
      framesById.set(record.id, record);
      return cloneFrame(record);
    },

    async updateCustomFrame(
      id: string,
      input: UpdateAvatarFrameRecordInput,
    ): Promise<UpdateCustomFrameResult> {
      if (!isUuid(id)) {
        return { status: 'not_found' };
      }
      const existing = framesById.get(id);
      if (!existing) {
        return { status: 'not_found' };
      }
      if (existing.isPreset) {
        return { status: 'cannot_edit_preset' };
      }
      const updated: AvatarFrameRecord = {
        ...existing,
        name: input.name !== undefined ? input.name : existing.name,
        config: input.config !== undefined ? { ...input.config } : { ...existing.config },
        overlayMediaId:
          input.overlayMediaId !== undefined
            ? input.overlayMediaId
            : existing.overlayMediaId,
      };
      framesById.set(id, updated);
      return { status: 'updated', frame: cloneFrame(updated) };
    },

    async deleteCustomFrame(id: string): Promise<DeleteCustomFrameResult> {
      if (!isUuid(id)) {
        return 'not_found';
      }
      const existing = framesById.get(id);
      if (!existing) {
        return 'not_found';
      }
      if (existing.isPreset) {
        return 'cannot_delete_preset';
      }

      for (const [username, activeFrameId] of activeFrameByUser.entries()) {
        if (activeFrameId === id) {
          activeFrameByUser.set(username, null);
        }
      }
      framesById.delete(id);
      return 'deleted';
    },
  };
}
