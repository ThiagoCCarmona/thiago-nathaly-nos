import { randomUUID } from 'node:crypto';
import {
  COUPLE_USERNAMES,
  PRESET_AVATAR_FRAMES,
  usernameSchema,
  type AvatarFrameDto,
  type CoupleUsername,
  type CreateAvatarFrameInput,
  type FrameConfig,
  type PartnerAvatarProfile,
  type PresetAvatarFrame,
  type UpdateAvatarFrameInput,
  type UpdatePartnerAvatarInput,
} from '@nos/shared';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import { avatarFrames, users } from '../db/schema.js';
import { isUuid, type MediaRepository } from './media.service.js';

const COUPLE_DISPLAY_NAMES: Record<CoupleUsername, string> = {
  thiago: 'Thiago',
  nathaly: 'Nathaly',
};

export class AvatarValidationError extends Error {
  readonly statusCode: 400;

  constructor(message: string) {
    super(message);
    this.name = 'AvatarValidationError';
    this.statusCode = 400;
  }
}

export class AvatarNotFoundError extends Error {
  readonly statusCode: 404;

  constructor(message: string) {
    super(message);
    this.name = 'AvatarNotFoundError';
    this.statusCode = 404;
  }
}

export interface AvatarFrameRecord {
  id: string;
  name: string;
  isPreset: boolean;
  config: FrameConfig;
  overlayMediaId: string | null;
  createdBy: string | null;
  createdAt: Date;
}

export interface CreateAvatarFrameRecordInput {
  name: string;
  isPreset: boolean;
  config: FrameConfig;
  overlayMediaId: string | null;
  createdBy: string | null;
}

export interface PartnerAvatarRecord {
  username: CoupleUsername;
  displayName: string;
  avatarMediaId: string | null;
  activeFrame: AvatarFrameRecord | null;
}

export interface UpdatePartnerAvatarRecordInput {
  avatarMediaId?: string | null;
  activeFrameId?: string | null;
}

export interface UpdateAvatarFrameRecordInput {
  name?: string;
  config?: FrameConfig;
  overlayMediaId?: string | null;
}

export type UpdateCustomFrameResult =
  | { status: 'updated'; frame: AvatarFrameRecord }
  | { status: 'not_found' }
  | { status: 'cannot_edit_preset' };

export type DeleteCustomFrameResult =
  | 'deleted'
  | 'not_found'
  | 'cannot_delete_preset';

/**
 * Returned by `AvatarRepository.updatePartnerAvatar`.
 * Note: `activeFrameId` validation intentionally lives inside
 * `AvatarRepository.updatePartnerAvatar`'s transaction (`FOR KEY SHARE` before
 * `UPDATE users`) to match `deleteCustomFrame`'s `avatar_frames -> users`
 * lock order and prevent TOCTOU FK errors (`23503`) or deadlocks (`40P01`).
 */
export type UpdatePartnerAvatarResult =
  | { status: 'updated'; profile: PartnerAvatarRecord }
  | { status: 'user_not_found' }
  | { status: 'frame_not_found' };

export interface AvatarRepository {
  seedPresetFrames(presets: readonly PresetAvatarFrame[]): Promise<void>;
  listPartnerProfiles(): Promise<PartnerAvatarRecord[]>;
  updatePartnerAvatar(
    targetUsername: CoupleUsername,
    input: UpdatePartnerAvatarRecordInput,
  ): Promise<UpdatePartnerAvatarResult>;
  listFrames(): Promise<AvatarFrameRecord[]>;
  findFrameById(id: string): Promise<AvatarFrameRecord | null>;
  createFrame(input: CreateAvatarFrameRecordInput): Promise<AvatarFrameRecord>;
  updateCustomFrame(
    id: string,
    input: UpdateAvatarFrameRecordInput,
  ): Promise<UpdateCustomFrameResult>;
  deleteCustomFrame(id: string): Promise<DeleteCustomFrameResult>;
}

export interface AvatarService {
  seedPresetFrames(): Promise<void>;
  listPartnerProfiles(): Promise<PartnerAvatarProfile[]>;
  updatePartnerAvatar(
    targetUsername: CoupleUsername,
    input: UpdatePartnerAvatarInput,
  ): Promise<PartnerAvatarProfile>;
  listFrames(): Promise<AvatarFrameDto[]>;
  createCustomFrame(
    createdBy: string,
    input: CreateAvatarFrameInput,
  ): Promise<AvatarFrameDto>;
  updateCustomFrame(
    id: string,
    input: UpdateAvatarFrameInput,
  ): Promise<AvatarFrameDto>;
  deleteCustomFrame(id: string): Promise<DeleteCustomFrameResult>;
}

function parseCoupleUsername(value: string): CoupleUsername {
  const parsed = usernameSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`Invalid couple username in avatar profile: ${value}`);
  }
  return parsed.data;
}

function toAvatarFrameDto(record: AvatarFrameRecord): AvatarFrameDto {
  return {
    id: record.id,
    name: record.name,
    isPreset: record.isPreset,
    config: record.config,
    overlayMediaId: record.overlayMediaId,
    overlayUrl: record.overlayMediaId
      ? `/api/media/${record.overlayMediaId}`
      : null,
    createdAt: record.createdAt.toISOString(),
  };
}

function toPartnerAvatarProfile(
  record: PartnerAvatarRecord,
): PartnerAvatarProfile {
  return {
    username: record.username,
    displayName: record.displayName,
    avatarMediaId: record.avatarMediaId,
    avatarUrl: record.avatarMediaId
      ? `/api/media/${record.avatarMediaId}`
      : null,
    activeFrame: record.activeFrame
      ? toAvatarFrameDto(record.activeFrame)
      : null,
  };
}

function mapJoinedProfileRow(row: {
  username: string;
  displayName: string;
  avatarMediaId: string | null;
  frameId: string | null;
  frameName: string | null;
  frameIsPreset: boolean | null;
  frameConfig: FrameConfig | null;
  frameOverlayMediaId: string | null;
  frameCreatedBy: string | null;
  frameCreatedAt: Date | null;
}): PartnerAvatarRecord {
  const activeFrame: AvatarFrameRecord | null =
    row.frameId &&
    row.frameName !== null &&
    row.frameIsPreset !== null &&
    row.frameConfig !== null &&
    row.frameCreatedAt !== null
      ? {
          id: row.frameId,
          name: row.frameName,
          isPreset: row.frameIsPreset,
          config: row.frameConfig,
          overlayMediaId: row.frameOverlayMediaId,
          createdBy: row.frameCreatedBy,
          createdAt: row.frameCreatedAt,
        }
      : null;

  return {
    username: parseCoupleUsername(row.username),
    displayName: row.displayName,
    avatarMediaId: row.avatarMediaId,
    activeFrame,
  };
}

async function validateAvatarMediaId(
  mediaRepo: Pick<MediaRepository, 'findMediaById'>,
  mediaId: string,
): Promise<void> {
  if (!isUuid(mediaId)) {
    throw new AvatarValidationError('ID de mídia de avatar inválido');
  }
  const record = await mediaRepo.findMediaById(mediaId);
  if (!record) {
    throw new AvatarValidationError('Mídia de avatar não encontrada');
  }
  if (record.visibilityScope !== 'private_avatar') {
    throw new AvatarValidationError(
      'Mídia de avatar deve pertencer ao escopo private_avatar',
    );
  }
}

async function validateFrameOverlayMediaId(
  mediaRepo: Pick<MediaRepository, 'findMediaById'>,
  mediaId: string,
): Promise<void> {
  if (!isUuid(mediaId)) {
    throw new AvatarValidationError('ID de mídia da moldura inválido');
  }
  const record = await mediaRepo.findMediaById(mediaId);
  if (!record) {
    throw new AvatarValidationError('Mídia da moldura não encontrada');
  }
  if (record.visibilityScope !== 'private_frame') {
    throw new AvatarValidationError(
      'Mídia da moldura deve pertencer ao escopo private_frame',
    );
  }
}

/** PostgreSQL-backed AvatarRepository powered by Drizzle ORM. */
export function createPgAvatarRepository(db: AppDatabase): AvatarRepository {
  return {
    async seedPresetFrames(
      presets: readonly PresetAvatarFrame[],
    ): Promise<void> {
      if (presets.length === 0) {
        return;
      }
      await db
        .insert(avatarFrames)
        .values(
          presets.map((preset) => ({
            id: preset.id,
            name: preset.name,
            isPreset: true,
            configJson: preset.config,
            overlayMediaId: null,
            createdBy: null,
          })),
        )
        .onConflictDoNothing({ target: avatarFrames.id });
    },

    async listPartnerProfiles(): Promise<PartnerAvatarRecord[]> {
      const rows = await db
        .select({
          username: users.username,
          displayName: users.displayName,
          avatarMediaId: users.avatarMediaId,
          frameId: avatarFrames.id,
          frameName: avatarFrames.name,
          frameIsPreset: avatarFrames.isPreset,
          frameConfig: avatarFrames.configJson,
          frameOverlayMediaId: avatarFrames.overlayMediaId,
          frameCreatedBy: avatarFrames.createdBy,
          frameCreatedAt: avatarFrames.createdAt,
        })
        .from(users)
        .leftJoin(avatarFrames, eq(users.activeFrameId, avatarFrames.id))
        .where(inArray(users.username, [...COUPLE_USERNAMES]));

      const byUsername = new Map<CoupleUsername, PartnerAvatarRecord>();
      for (const row of rows) {
        const mapped = mapJoinedProfileRow(row);
        byUsername.set(mapped.username, mapped);
      }

      return COUPLE_USERNAMES.map(
        (username) =>
          byUsername.get(username) ?? {
            username,
            displayName: COUPLE_DISPLAY_NAMES[username],
            avatarMediaId: null,
            activeFrame: null,
          },
      );
    },

    async updatePartnerAvatar(
      targetUsername: CoupleUsername,
      input: UpdatePartnerAvatarRecordInput,
    ): Promise<UpdatePartnerAvatarResult> {
      return db.transaction(async (tx) => {
        if (input.activeFrameId !== undefined && input.activeFrameId !== null) {
          if (!isUuid(input.activeFrameId)) {
            return { status: 'frame_not_found' };
          }
          // Lock avatar_frames before users to match deleteCustomFrame's lock
          // order (avatar_frames -> users) and prevent 40P01 deadlocks / 23503 FKs.
          const [frame] = await tx
            .select({ id: avatarFrames.id })
            .from(avatarFrames)
            .where(eq(avatarFrames.id, input.activeFrameId))
            .for('key share');

          if (!frame) {
            return { status: 'frame_not_found' };
          }
        }

        const updates: Partial<typeof users.$inferInsert> = {};
        if (input.avatarMediaId !== undefined) {
          updates.avatarMediaId = input.avatarMediaId;
        }
        if (input.activeFrameId !== undefined) {
          updates.activeFrameId = input.activeFrameId;
        }

        if (Object.keys(updates).length > 0) {
          const [updated] = await tx
            .update(users)
            .set(updates)
            .where(eq(users.username, targetUsername))
            .returning({ username: users.username });

          if (!updated) {
            return { status: 'user_not_found' };
          }
        }

        const [row] = await tx
          .select({
            username: users.username,
            displayName: users.displayName,
            avatarMediaId: users.avatarMediaId,
            frameId: avatarFrames.id,
            frameName: avatarFrames.name,
            frameIsPreset: avatarFrames.isPreset,
            frameConfig: avatarFrames.configJson,
            frameOverlayMediaId: avatarFrames.overlayMediaId,
            frameCreatedBy: avatarFrames.createdBy,
            frameCreatedAt: avatarFrames.createdAt,
          })
          .from(users)
          .leftJoin(avatarFrames, eq(users.activeFrameId, avatarFrames.id))
          .where(eq(users.username, targetUsername))
          .limit(1);

        if (!row) {
          return { status: 'user_not_found' };
        }
        return { status: 'updated', profile: mapJoinedProfileRow(row) };
      });
    },

    async listFrames(): Promise<AvatarFrameRecord[]> {
      return db
        .select({
          id: avatarFrames.id,
          name: avatarFrames.name,
          isPreset: avatarFrames.isPreset,
          config: avatarFrames.configJson,
          overlayMediaId: avatarFrames.overlayMediaId,
          createdBy: avatarFrames.createdBy,
          createdAt: avatarFrames.createdAt,
        })
        .from(avatarFrames)
        .orderBy(
          desc(avatarFrames.isPreset),
          asc(avatarFrames.createdAt),
          asc(avatarFrames.id),
        );
    },

    async findFrameById(id: string): Promise<AvatarFrameRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const [row] = await db
        .select({
          id: avatarFrames.id,
          name: avatarFrames.name,
          isPreset: avatarFrames.isPreset,
          config: avatarFrames.configJson,
          overlayMediaId: avatarFrames.overlayMediaId,
          createdBy: avatarFrames.createdBy,
          createdAt: avatarFrames.createdAt,
        })
        .from(avatarFrames)
        .where(eq(avatarFrames.id, id))
        .limit(1);

      return row ?? null;
    },

    async createFrame(
      input: CreateAvatarFrameRecordInput,
    ): Promise<AvatarFrameRecord> {
      const [row] = await db
        .insert(avatarFrames)
        .values({
          id: randomUUID(),
          name: input.name,
          isPreset: input.isPreset,
          configJson: input.config,
          overlayMediaId: input.overlayMediaId,
          createdBy: input.createdBy,
        })
        .returning({
          id: avatarFrames.id,
          name: avatarFrames.name,
          isPreset: avatarFrames.isPreset,
          config: avatarFrames.configJson,
          overlayMediaId: avatarFrames.overlayMediaId,
          createdBy: avatarFrames.createdBy,
          createdAt: avatarFrames.createdAt,
        });

      if (!row) {
        throw new Error('Failed to create avatar frame');
      }
      return row;
    },

    async updateCustomFrame(
      id: string,
      input: UpdateAvatarFrameRecordInput,
    ): Promise<UpdateCustomFrameResult> {
      if (!isUuid(id)) {
        return { status: 'not_found' };
      }

      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select({
            id: avatarFrames.id,
            name: avatarFrames.name,
            isPreset: avatarFrames.isPreset,
            config: avatarFrames.configJson,
            overlayMediaId: avatarFrames.overlayMediaId,
            createdBy: avatarFrames.createdBy,
            createdAt: avatarFrames.createdAt,
          })
          .from(avatarFrames)
          .where(eq(avatarFrames.id, id))
          .for('update');

        if (!existing) {
          return { status: 'not_found' };
        }
        if (existing.isPreset) {
          return { status: 'cannot_edit_preset' };
        }

        const updates: Partial<typeof avatarFrames.$inferInsert> = {};
        if (input.name !== undefined) updates.name = input.name;
        if (input.config !== undefined) updates.configJson = input.config;
        if (input.overlayMediaId !== undefined) {
          updates.overlayMediaId = input.overlayMediaId;
        }

        if (Object.keys(updates).length === 0) {
          return { status: 'updated', frame: existing };
        }

        const [updated] = await tx
          .update(avatarFrames)
          .set(updates)
          .where(eq(avatarFrames.id, id))
          .returning({
            id: avatarFrames.id,
            name: avatarFrames.name,
            isPreset: avatarFrames.isPreset,
            config: avatarFrames.configJson,
            overlayMediaId: avatarFrames.overlayMediaId,
            createdBy: avatarFrames.createdBy,
            createdAt: avatarFrames.createdAt,
          });

        if (!updated) {
          return { status: 'not_found' };
        }
        return { status: 'updated', frame: updated };
      });
    },

    async deleteCustomFrame(id: string): Promise<DeleteCustomFrameResult> {
      if (!isUuid(id)) {
        return 'not_found';
      }

      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ id: avatarFrames.id, isPreset: avatarFrames.isPreset })
          .from(avatarFrames)
          .where(eq(avatarFrames.id, id))
          .for('update');

        if (!existing) {
          return 'not_found';
        }
        if (existing.isPreset) {
          return 'cannot_delete_preset';
        }

        await tx
          .update(users)
          .set({ activeFrameId: null })
          .where(eq(users.activeFrameId, id));

        await tx.delete(avatarFrames).where(eq(avatarFrames.id, id));
        return 'deleted';
      });
    },
  };
}

/**
 * Creates the private partner avatars and customizable Frame Studio service.
 * Enforces `private_avatar` and `private_frame` media scope isolation,
 * idempotent preset seeding, partner cross-editing, and preset delete protection.
 */
export function createAvatarService(
  repo: AvatarRepository,
  mediaRepo: Pick<MediaRepository, 'findMediaById'>,
): AvatarService {
  return {
    async seedPresetFrames(): Promise<void> {
      await repo.seedPresetFrames(PRESET_AVATAR_FRAMES);
    },

    async listPartnerProfiles(): Promise<PartnerAvatarProfile[]> {
      const records = await repo.listPartnerProfiles();
      return records.map(toPartnerAvatarProfile);
    },

    async updatePartnerAvatar(
      targetUsername: CoupleUsername,
      input: UpdatePartnerAvatarInput,
    ): Promise<PartnerAvatarProfile> {
      if (input.avatarMediaId !== undefined && input.avatarMediaId !== null) {
        await validateAvatarMediaId(mediaRepo, input.avatarMediaId);
      }
      if (
        input.activeFrameId !== undefined &&
        input.activeFrameId !== null &&
        !isUuid(input.activeFrameId)
      ) {
        throw new AvatarValidationError('ID de moldura inválido');
      }

      const patch: UpdatePartnerAvatarRecordInput = {};
      if (input.avatarMediaId !== undefined) {
        patch.avatarMediaId = input.avatarMediaId;
      }
      if (input.activeFrameId !== undefined) {
        patch.activeFrameId = input.activeFrameId;
      }

      const result = await repo.updatePartnerAvatar(targetUsername, patch);
      if (result.status === 'frame_not_found') {
        throw new AvatarValidationError('Moldura não encontrada');
      }
      if (result.status === 'user_not_found') {
        throw new AvatarNotFoundError(`Perfil "${targetUsername}" não encontrado`);
      }
      return toPartnerAvatarProfile(result.profile);
    },

    async listFrames(): Promise<AvatarFrameDto[]> {
      const records = await repo.listFrames();
      return records.map(toAvatarFrameDto);
    },

    async createCustomFrame(
      createdBy: string,
      input: CreateAvatarFrameInput,
    ): Promise<AvatarFrameDto> {
      if (input.overlayMediaId !== undefined && input.overlayMediaId !== null) {
        await validateFrameOverlayMediaId(mediaRepo, input.overlayMediaId);
      }

      const created = await repo.createFrame({
        name: input.name,
        isPreset: false,
        config: input.config,
        overlayMediaId: input.overlayMediaId ?? null,
        createdBy,
      });
      return toAvatarFrameDto(created);
    },

    async updateCustomFrame(
      id: string,
      input: UpdateAvatarFrameInput,
    ): Promise<AvatarFrameDto> {
      if (input.overlayMediaId !== undefined && input.overlayMediaId !== null) {
        await validateFrameOverlayMediaId(mediaRepo, input.overlayMediaId);
      }

      const patch: UpdateAvatarFrameRecordInput = {};
      if (input.name !== undefined) patch.name = input.name;
      if (input.config !== undefined) patch.config = input.config;
      if (input.overlayMediaId !== undefined) {
        patch.overlayMediaId = input.overlayMediaId;
      }

      const result = await repo.updateCustomFrame(id, patch);
      if (result.status === 'not_found') {
        throw new AvatarNotFoundError('Moldura não encontrada');
      }
      if (result.status === 'cannot_edit_preset') {
        throw new AvatarValidationError('Molduras padrão não podem ser editadas');
      }
      return toAvatarFrameDto(result.frame);
    },

    async deleteCustomFrame(id: string): Promise<DeleteCustomFrameResult> {
      return repo.deleteCustomFrame(id);
    },
  };
}
