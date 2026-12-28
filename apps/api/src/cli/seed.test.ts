import {
  DEFAULT_QUICK_NOTIFICATIONS,
  PRESET_AVATAR_FRAMES,
} from '@nos/shared';
import { describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../config/env.js';
import { createAuthService } from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';
import { createAvatarService } from '../services/avatar.service.js';
import { createInMemoryAvatarRepository } from '../services/avatar.test-helpers.js';
import { createInMemoryMediaRepository } from '../services/media.test-helpers.js';
import { createPushService } from '../services/push.service.js';
import { createInMemoryPushRepository } from '../services/push.test-helpers.js';
import { seedCoupleDatabase } from './seed.js';

describe('seed CLI', () => {
  it('fails clearly if seed password env vars are missing when users do not exist yet', async () => {
    const repo = createInMemoryAuthRepository();
    const authService = createAuthService(repo);
    const ensureCoupleSettings = vi.fn(async () => {});
    const seedPresetFrames = vi.fn(async () => {});
    const seedQuickNotifications = vi.fn(async () => {});

    await expect(
      seedCoupleDatabase({
        env: {},
        repo,
        authService,
        ensureCoupleSettings,
        seedPresetFrames,
        seedQuickNotifications,
      }),
    ).rejects.toThrow(/SEED_THIAGO_PASSWORD, SEED_NATHALY_PASSWORD/);
    expect(ensureCoupleSettings).not.toHaveBeenCalled();
    expect(seedPresetFrames).not.toHaveBeenCalled();
    expect(seedQuickNotifications).not.toHaveBeenCalled();
  });

  it('seeds couple users, couple_settings, 6 preset avatar frames, and default quick notifications idempotently even without passwords set', async () => {
    const repo = createInMemoryAuthRepository();
    const authService = createAuthService(repo);
    const mediaRepo = createInMemoryMediaRepository();
    const avatarService = createAvatarService(
      createInMemoryAvatarRepository({ getUsers: () => repo.getUsers() }),
      mediaRepo,
    );
    const pushService = createPushService(
      createInMemoryPushRepository({ getUsers: () => repo.getUsers() }),
      { env: loadEnv({ NODE_ENV: 'test' }) },
    );
    const ensureCoupleSettings = vi.fn(async () => {});
    const seedPresetFrames = vi.fn(() => avatarService.seedPresetFrames());
    const seedQuickNotifications = vi.fn(() => pushService.seedDefaultPresets());

    const first = await seedCoupleDatabase({
      env: {
        SEED_THIAGO_PASSWORD: 'initial-thiago-pass',
        SEED_NATHALY_PASSWORD: 'initial-nathaly-pass',
      },
      repo,
      authService,
      ensureCoupleSettings,
      seedPresetFrames,
      seedQuickNotifications,
    });
    expect(first.created).toEqual(['thiago', 'nathaly']);
    expect(ensureCoupleSettings).toHaveBeenCalledTimes(1);
    expect(seedPresetFrames).toHaveBeenCalledTimes(1);
    expect(seedQuickNotifications).toHaveBeenCalledTimes(1);
    expect(await avatarService.listFrames()).toHaveLength(
      PRESET_AVATAR_FRAMES.length,
    );
    expect(await pushService.listPresets()).toHaveLength(
      DEFAULT_QUICK_NOTIFICATIONS.length,
    );

    const second = await seedCoupleDatabase({
      env: {},
      repo,
      authService,
      ensureCoupleSettings,
      seedPresetFrames,
      seedQuickNotifications,
    });
    expect(second.created).toEqual([]);
    expect(ensureCoupleSettings).toHaveBeenCalledTimes(2);
    expect(seedPresetFrames).toHaveBeenCalledTimes(2);
    expect(seedQuickNotifications).toHaveBeenCalledTimes(2);
    const framesAfterSecond = await avatarService.listFrames();
    expect(framesAfterSecond).toHaveLength(PRESET_AVATAR_FRAMES.length);
    expect(framesAfterSecond.map((frame) => frame.id)).toEqual(
      PRESET_AVATAR_FRAMES.map((preset) => preset.id),
    );
    const presetsAfterSecond = await pushService.listPresets();
    expect(presetsAfterSecond).toHaveLength(DEFAULT_QUICK_NOTIFICATIONS.length);
    expect(presetsAfterSecond.map((preset) => preset.id)).toEqual(
      DEFAULT_QUICK_NOTIFICATIONS.map((preset) => preset.id),
    );
    expect(
      await authService.authenticate('thiago', 'initial-thiago-pass'),
    ).not.toBeNull();
    expect(
      await authService.authenticate('nathaly', 'initial-nathaly-pass'),
    ).not.toBeNull();
  });
});
