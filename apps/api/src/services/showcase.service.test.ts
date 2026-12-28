import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createInMemoryAuthRepository } from './auth.test-helpers.js';
import { createInMemoryMediaRepository } from './media.test-helpers.js';
import { createPostsService } from './posts.service.js';
import { createInMemoryPostsRepository } from './posts.test-helpers.js';
import {
  createShowcaseService,
  ShowcaseValidationError,
} from './showcase.service.js';
import { createInMemoryShowcaseRepository } from './showcase.test-helpers.js';
import { createTimelineService } from './timeline.service.js';
import { createInMemoryTimelineRepository } from './timeline.test-helpers.js';

function createFixture(fixedNow: Date = new Date('2026-12-28T15:30:00.000Z')) {
  const nowFn = () => new Date(fixedNow.getTime());
  const authRepo = createInMemoryAuthRepository();
  const mediaRepo = createInMemoryMediaRepository();
  const postsRepo = createInMemoryPostsRepository({
    getUsers: () => authRepo.getUsers(),
    mediaRepo,
    now: nowFn,
  });
  const postsService = createPostsService(postsRepo, mediaRepo);
  const timelineRepo = createInMemoryTimelineRepository({
    getUsers: () => authRepo.getUsers(),
    mediaRepo,
    now: nowFn,
  });
  const timelineService = createTimelineService(timelineRepo, mediaRepo);
  const showcaseRepo = createInMemoryShowcaseRepository({ now: nowFn });
  const showcaseService = createShowcaseService(showcaseRepo, {
    mediaRepo,
    postsService,
    timelineService,
  });

  return {
    authRepo,
    mediaRepo,
    postsRepo,
    postsService,
    timelineRepo,
    timelineService,
    showcaseRepo,
    showcaseService,
    fixedNow,
  };
}

describe('ShowcaseService', () => {
  it('returns default settings, validates public_cover scope, and preserves omitted fields on update', async () => {
    const { mediaRepo, showcaseService } = createFixture();

    expect(await showcaseService.getCoupleSettings()).toEqual({
      publicCoverMediaId: null,
      publicCoverUrl: null,
      publicSubtitle: null,
      regionCity: null,
    });

    const cover = await mediaRepo.createMedia({
      id: randomUUID(),
      storagePath: 'cover.webp',
      mimeType: 'image/webp',
      width: 1200,
      height: 800,
      sizeBytes: 1234,
      ownerUserId: null,
      visibilityScope: 'public_cover',
    });
    const privateAvatar = await mediaRepo.createMedia({
      id: randomUUID(),
      storagePath: 'avatar.webp',
      mimeType: 'image/webp',
      width: 512,
      height: 512,
      sizeBytes: 1234,
      ownerUserId: null,
      visibilityScope: 'private_avatar',
    });
    const postPhoto = await mediaRepo.createMedia({
      id: randomUUID(),
      storagePath: 'post.webp',
      mimeType: 'image/webp',
      width: 800,
      height: 600,
      sizeBytes: 1234,
      ownerUserId: null,
      visibilityScope: 'post',
    });

    for (const badId of [
      privateAvatar.id,
      postPhoto.id,
      randomUUID(),
      'not-a-uuid',
    ]) {
      await expect(
        showcaseService.updateCoupleSettings({ publicCoverMediaId: badId }),
      ).rejects.toBeInstanceOf(ShowcaseValidationError);
    }

    const updated1 = await showcaseService.updateCoupleSettings({
      publicCoverMediaId: cover.id,
      publicSubtitle: 'Nosso cantinho',
      regionCity: 'Curitiba',
    });
    expect(updated1).toEqual({
      publicCoverMediaId: cover.id,
      publicCoverUrl: `/api/media/${cover.id}`,
      publicSubtitle: 'Nosso cantinho',
      regionCity: 'Curitiba',
    });

    const updated2 = await showcaseService.updateCoupleSettings({
      publicSubtitle: 'Juntos desde 2023',
    });
    expect(updated2).toEqual({
      publicCoverMediaId: cover.id,
      publicCoverUrl: `/api/media/${cover.id}`,
      publicSubtitle: 'Juntos desde 2023',
      regionCity: 'Curitiba',
    });

    const cleared = await showcaseService.updateCoupleSettings({
      publicCoverMediaId: null,
    });
    expect(cleared).toEqual({
      publicCoverMediaId: null,
      publicCoverUrl: null,
      publicSubtitle: 'Juntos desde 2023',
      regionCity: 'Curitiba',
    });
  });

  it('computes counter days, sorts deterministically, resets only since_reset, and handles missing IDs', async () => {
    const { showcaseService, fixedNow } = createFixture();

    const countUp = await showcaseService.createCounter(
      {
        title: 'Dias juntos',
        mode: 'count_up',
        referenceDate: '2026-12-18',
        accentColor: 'pink',
        isPublic: true,
        sortOrder: 1,
      },
      fixedNow,
    );
    const countdown = await showcaseService.createCounter(
      {
        title: 'Próxima viagem',
        mode: 'countdown',
        referenceDate: '2027-01-07',
        accentColor: 'blue',
        isPublic: true,
        sortOrder: 0,
      },
      fixedNow,
    );
    const sinceReset = await showcaseService.createCounter(
      {
        title: 'Sem brigar',
        mode: 'since_reset',
        referenceDate: '2026-12-23',
        accentColor: 'green',
        isPublic: false,
        sortOrder: 2,
      },
      fixedNow,
    );

    expect(countUp.days).toBe(10);
    expect(countdown.days).toBe(10);
    expect(sinceReset.days).toBe(5);

    const allCounters = await showcaseService.listCounters(false, fixedNow);
    expect(allCounters.map((c) => c.id)).toEqual([
      countdown.id,
      countUp.id,
      sinceReset.id,
    ]);

    const publicCounters = await showcaseService.listCounters(true, fixedNow);
    expect(publicCounters.map((c) => c.id)).toEqual([countdown.id, countUp.id]);

    await expect(
      showcaseService.resetCounter(countUp.id, fixedNow),
    ).rejects.toBeInstanceOf(ShowcaseValidationError);
    await expect(
      showcaseService.resetCounter(countdown.id, fixedNow),
    ).rejects.toBeInstanceOf(ShowcaseValidationError);

    expect(await showcaseService.resetCounter(randomUUID(), fixedNow)).toBeNull();
    expect(await showcaseService.resetCounter('not-a-uuid', fixedNow)).toBeNull();

    const reset = await showcaseService.resetCounter(sinceReset.id, fixedNow);
    expect(reset).not.toBeNull();
    expect(reset?.referenceDate).toBe('2026-12-28');
    expect(reset?.days).toBe(0);

    const patched = await showcaseService.updateCounter(
      sinceReset.id,
      { isPublic: true, title: 'Dias em paz' },
      fixedNow,
    );
    expect(patched?.isPublic).toBe(true);
    expect(patched?.title).toBe('Dias em paz');
    expect(await showcaseService.updateCounter('not-a-uuid', { title: 'X' })).toBeNull();

    expect(await showcaseService.deleteCounter('not-a-uuid')).toBe(false);
    expect(await showcaseService.deleteCounter(sinceReset.id)).toBe(true);
    expect(await showcaseService.deleteCounter(sinceReset.id)).toBe(false);
  });

  it('strictly projects PublicShowcaseDto and rejects leaked private fields', async () => {
    const {
      authRepo,
      mediaRepo,
      postsService,
      timelineService,
      showcaseRepo,
      showcaseService,
      fixedNow,
    } = createFixture();

    await authRepo.createUserIfAbsent({
      username: 'thiago',
      displayName: 'Thiago',
      passwordHash: 'hashed',
    });
    const thiago = await authRepo.findUserByUsername('thiago');
    if (!thiago) {
      throw new Error('Expected seeded thiago user');
    }

    const cover = await mediaRepo.createMedia({
      id: randomUUID(),
      storagePath: 'cover.webp',
      mimeType: 'image/webp',
      width: 1200,
      height: 800,
      sizeBytes: 2048,
      ownerUserId: thiago.id,
      visibilityScope: 'public_cover',
    });
    await showcaseService.updateCoupleSettings({
      publicCoverMediaId: cover.id,
      publicSubtitle: 'Nossa história pública',
      regionCity: 'Segredo da cidade',
    });

    await showcaseService.createCounter(
      {
        title: 'Público',
        mode: 'count_up',
        referenceDate: '2026-12-20',
        accentColor: 'pink',
        isPublic: true,
        sortOrder: 0,
      },
      fixedNow,
    );
    await showcaseService.createCounter(
      {
        title: 'Privado',
        mode: 'count_up',
        referenceDate: '2026-12-20',
        accentColor: 'blue',
        isPublic: false,
        sortOrder: 1,
      },
      fixedNow,
    );

    const publicPost = await postsService.createPost(thiago.id, {
      content: 'Memória pública',
      mediaIds: [],
      isPublic: true,
    });
    await postsService.createPost(thiago.id, {
      content: 'Memória privada',
      mediaIds: [],
      isPublic: false,
    });
    const visitorKey = `visitor:${randomUUID()}`;
    await postsService.toggleLike(publicPost.id, visitorKey, false);

    await timelineService.createTimelineItem(thiago.id, {
      title: 'Marco público',
      eventDate: '2026-12-01',
      mediaIds: [],
      isPublic: true,
    });
    await timelineService.createTimelineItem(thiago.id, {
      title: 'Marco privado',
      eventDate: '2026-12-02',
      mediaIds: [],
      isPublic: false,
    });

    const showcase = await showcaseService.getPublicShowcase(visitorKey, fixedNow);
    expect(showcase.publicCoverUrl).toBe(`/api/media/${cover.id}`);
    expect(showcase.publicSubtitle).toBe('Nossa história pública');
    expect(showcase.counters).toHaveLength(1);
    expect(showcase.counters[0]?.isPublic).toBe(true);
    expect(showcase.posts).toHaveLength(1);
    expect(showcase.posts[0]?.likedByMe).toBe(true);
    expect(showcase.timeline).toHaveLength(1);
    expect(Object.keys(showcase).sort()).toEqual([
      'counters',
      'posts',
      'publicCoverUrl',
      'publicSubtitle',
      'timeline',
    ]);

    // Defense-in-depth: strict schema rejects private avatar leaks from downstream services
    const leakyService = createShowcaseService(showcaseRepo, {
      mediaRepo,
      postsService: {
        async listPublicPosts() {
          return [
            {
              id: randomUUID(),
              authorDisplayName: 'Thiago',
              content: 'Leak test',
              media: [],
              likeCount: 0,
              likedByMe: false,
              createdAt: fixedNow.toISOString(),
              avatarUrl: '/api/media/private-avatar',
            } as never,
          ];
        },
      },
      timelineService,
    });

    await expect(
      leakyService.getPublicShowcase(null, fixedNow),
    ).rejects.toThrow();
  });
});
