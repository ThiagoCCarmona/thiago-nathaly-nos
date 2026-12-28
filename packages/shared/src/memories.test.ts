import { describe, expect, it } from 'vitest';
import {
  PRESET_AVATAR_FRAMES,
  accentColorSchema,
  avatarFrameDtoSchema,
  computeCounterDays,
  counterDtoSchema,
  counterModeSchema,
  coupleSettingsDtoSchema,
  createAvatarFrameSchema,
  createCounterSchema,
  createPostSchema,
  createTimelineItemSchema,
  frameBorderStyleSchema,
  frameConfigSchema,
  partnerAvatarProfileSchema,
  postDtoSchema,
  postLikeResponseSchema,
  publicPostDtoSchema,
  publicShowcaseDtoSchema,
  publicTimelineItemDtoSchema,
  timelineItemDtoSchema,
  updateCounterSchema,
  updateCoupleSettingsSchema,
  updatePartnerAvatarSchema,
  updatePostSchema,
  updateTimelineItemSchema,
} from './index.js';

describe('@nos/shared Phase 1 memories contracts', () => {
  describe('computeCounterDays', () => {
    it('computes elapsed days for count_up', () => {
      const now = new Date('2026-12-28T15:30:00.000Z');
      expect(computeCounterDays('count_up', '2025-10-26', now)).toBe(428);
      // Future reference date clamps at 0
      expect(computeCounterDays('count_up', '2027-01-10', now)).toBe(0);
    });

    it('computes 0 days when since_reset is reset today and increments in subsequent days', () => {
      const today = new Date('2026-12-28T23:59:59.000Z');
      const threeDaysLater = new Date('2026-12-31T01:00:00.000Z');
      expect(computeCounterDays('since_reset', '2026-12-28', today)).toBe(0);
      expect(computeCounterDays('since_reset', '2026-12-28', threeDaysLater)).toBe(3);
    });

    it('computes remaining days for countdown and clamps to 0 once date passes', () => {
      const now = new Date('2026-12-28T12:00:00.000Z');
      expect(computeCounterDays('countdown', '2027-01-07', now)).toBe(10);
      expect(computeCounterDays('countdown', '2026-12-28', now)).toBe(0);
      expect(computeCounterDays('countdown', '2026-12-20', now)).toBe(0);
    });

    it('rejects invalid calendar dates', () => {
      expect(() => computeCounterDays('count_up', '2026-02-30')).toThrow();
      expect(() => computeCounterDays('count_up', 'not-a-date')).toThrow();
    });
  });

  describe('counter schemas', () => {
    it('validates modes, accent colors, create/update/dto schemas', () => {
      expect(counterModeSchema.options).toEqual(['count_up', 'since_reset', 'countdown']);
      expect(accentColorSchema.options).toEqual(['pink', 'blue', 'green']);

      const created = createCounterSchema.parse({
        title: 'Juntos desde',
        mode: 'count_up',
        referenceDate: '2025-10-26',
      });
      expect(created.accentColor).toBe('pink');
      expect(created.isPublic).toBe(true);
      expect(created.sortOrder).toBe(0);

      expect(updateCounterSchema.parse({ isPublic: false })).toEqual({ isPublic: false });
      expect(() =>
        createCounterSchema.parse({
          title: 'Invalido',
          mode: 'count_up',
          referenceDate: '2026-02-30',
        }),
      ).toThrow();

      expect(
        counterDtoSchema.parse({
          id: 'c1',
          title: 'Juntos desde',
          mode: 'count_up',
          referenceDate: '2025-10-26',
          accentColor: 'pink',
          isPublic: true,
          sortOrder: 0,
          days: 428,
          updatedAt: '2026-12-28T12:00:00.000Z',
        }).days,
      ).toBe(428);
    });
  });

  describe('frameConfigSchema & PRESET_AVATAR_FRAMES', () => {
    it('validates valid hex colors, border styles, thickness 2..8, and badge <= 6 chars', () => {
      expect(frameBorderStyleSchema.options).toEqual([
        'solid',
        'gradient',
        'double',
        'dashed',
        'glow',
      ]);

      const valid = frameConfigSchema.parse({
        borderStyle: 'gradient',
        primaryColor: '#FF4D94',
        secondaryColor: '#38BDF8',
        thickness: 4,
        badgeText: 'T+N',
        badgeBgColor: '#050507',
        badgeTextColor: '#FAFAFC',
      });
      expect(valid.thickness).toBe(4);
      expect(valid.badgeText).toBe('T+N');

      expect(() =>
        frameConfigSchema.parse({
          borderStyle: 'solid',
          primaryColor: 'red',
          thickness: 3,
        }),
      ).toThrow();

      expect(() =>
        frameConfigSchema.parse({
          borderStyle: 'solid',
          primaryColor: '#FF4D94',
          thickness: 3,
          badgeText: '1234567',
        }),
      ).toThrow();

      expect(() =>
        frameConfigSchema.parse({
          borderStyle: 'solid',
          primaryColor: '#FF4D94',
          thickness: 1,
        }),
      ).toThrow();

      expect(() =>
        frameConfigSchema.parse({
          borderStyle: 'solid',
          primaryColor: '#FF4D94',
          thickness: 9,
        }),
      ).toThrow();
    });

    it('provides 6 unique Neon Suave presets with deterministic UUIDs that validate against frameConfigSchema', () => {
      expect(PRESET_AVATAR_FRAMES.length).toBeGreaterThanOrEqual(6);
      const ids = new Set(PRESET_AVATAR_FRAMES.map((p) => p.id));
      const slugs = new Set(PRESET_AVATAR_FRAMES.map((p) => p.slug));
      expect(ids.size).toBe(PRESET_AVATAR_FRAMES.length);
      expect(slugs.size).toBe(PRESET_AVATAR_FRAMES.length);

      for (const preset of PRESET_AVATAR_FRAMES) {
        expect(preset.id).toMatch(
          /^00000000-0000-4000-a000-00000000000[1-6]$/,
        );
        expect(() => frameConfigSchema.parse(preset.config)).not.toThrow();
      }
    });

    it('validates createAvatarFrameSchema, avatarFrameDtoSchema, updatePartnerAvatarSchema, and partnerAvatarProfileSchema', () => {
      const frameInput = createAvatarFrameSchema.parse({
        name: 'Custom Glow',
        config: {
          borderStyle: 'glow',
          primaryColor: '#34D399',
          thickness: 4,
        },
        overlayMediaId: null,
      });
      expect(frameInput.name).toBe('Custom Glow');

      const frameDto = avatarFrameDtoSchema.parse({
        id: '00000000-0000-4000-a000-000000000001',
        name: 'Neon Rosa',
        isPreset: true,
        config: PRESET_AVATAR_FRAMES[0].config,
        overlayMediaId: null,
        overlayUrl: null,
        createdAt: '2026-12-28T12:00:00.000Z',
      });

      expect(
        updatePartnerAvatarSchema.parse({
          avatarMediaId: 'media-1',
          activeFrameId: frameDto.id,
        }),
      ).toEqual({
        avatarMediaId: 'media-1',
        activeFrameId: frameDto.id,
      });

      expect(
        partnerAvatarProfileSchema.parse({
          username: 'nathaly',
          displayName: 'Nathaly',
          avatarMediaId: 'media-1',
          avatarUrl: '/api/media/media-1',
          activeFrame: frameDto,
        }).username,
      ).toBe('nathaly');
    });
  });

  describe('posts, timeline, settings & public showcase privacy contracts', () => {
    it('validates createPostSchema and updatePostSchema', () => {
      const post = createPostSchema.parse({
        content: 'Nosso jantar especial',
        mediaIds: ['m1'],
        isPublic: true,
      });
      expect(post.isPublic).toBe(true);
      expect(() => createPostSchema.parse({ content: '   ', mediaIds: [] })).toThrow();
      expect(updatePostSchema.parse({ isPublic: false })).toEqual({ isPublic: false });
      expect(postLikeResponseSchema.parse({ liked: true, likeCount: 1 })).toEqual({
        liked: true,
        likeCount: 1,
      });
    });

    it('validates createTimelineItemSchema with YYYY-MM-DD and lat/lng bounds', () => {
      const item = createTimelineItemSchema.parse({
        title: 'Primeiro encontro',
        description: 'Café na Paulista',
        eventDate: '2025-10-26',
        locationName: 'São Paulo',
        lat: -23.5614,
        lng: -46.6559,
        mediaIds: ['m2'],
        isPublic: true,
      });
      expect(item.eventDate).toBe('2025-10-26');

      expect(() =>
        createTimelineItemSchema.parse({
          title: 'Data ruim',
          eventDate: '2025-13-01',
        }),
      ).toThrow();

      expect(() =>
        createTimelineItemSchema.parse({
          title: 'Lat fora',
          eventDate: '2025-10-26',
          lat: -91,
        }),
      ).toThrow();

      expect(() =>
        createTimelineItemSchema.parse({
          title: 'Lng fora',
          eventDate: '2025-10-26',
          lng: 181,
        }),
      ).toThrow();

      expect(updateTimelineItemSchema.parse({ title: 'Atualizado' })).toEqual({
        title: 'Atualizado',
      });
    });

    it('validates updateCoupleSettingsSchema and coupleSettingsDtoSchema', () => {
      expect(
        updateCoupleSettingsSchema.parse({
          publicCoverMediaId: 'm-cover',
          publicSubtitle: 'Thiago & Nathaly',
          regionCity: 'São Paulo',
        }).regionCity,
      ).toBe('São Paulo');

      expect(
        coupleSettingsDtoSchema.parse({
          publicCoverMediaId: 'm-cover',
          publicCoverUrl: '/api/media/m-cover',
          publicSubtitle: 'Thiago & Nathaly',
          regionCity: 'São Paulo',
        }).publicCoverUrl,
      ).toBe('/api/media/m-cover');
    });

    it('enforces strict separation between private DTOs and publicShowcaseDtoSchema (no avatarUrl/activeFrame/username)', () => {
      const privatePost = postDtoSchema.parse({
        id: 'p1',
        author: { id: 'u1', username: 'thiago', displayName: 'Thiago' },
        content: 'Momento nosso',
        media: [{ id: 'm1', url: '/api/media/m1', width: 1080, height: 1080 }],
        isPublic: true,
        likeCount: 2,
        likedByMe: false,
        createdAt: '2026-12-28T12:00:00.000Z',
        updatedAt: '2026-12-28T12:00:00.000Z',
      });
      expect(privatePost.author.username).toBe('thiago');

      const privateTimeline = timelineItemDtoSchema.parse({
        id: 't1',
        author: { id: 'u2', username: 'nathaly', displayName: 'Nathaly' },
        title: 'Viagem',
        description: null,
        eventDate: '2026-06-12',
        locationName: 'Campos do Jordão',
        lat: -22.739,
        lng: -45.591,
        media: [],
        isPublic: true,
        createdAt: '2026-12-28T12:00:00.000Z',
      });
      expect(privateTimeline.isPublic).toBe(true);

      const validShowcase = publicShowcaseDtoSchema.parse({
        publicCoverUrl: '/api/media/cover',
        publicSubtitle: 'Nosso cantinho',
        counters: [],
        posts: [
          {
            id: 'p1',
            authorDisplayName: 'Thiago',
            content: 'Momento nosso',
            media: [{ id: 'm1', url: '/api/media/m1', width: 1080, height: 1080 }],
            likeCount: 2,
            likedByMe: false,
            createdAt: '2026-12-28T12:00:00.000Z',
          },
        ],
        timeline: [
          {
            id: 't1',
            authorDisplayName: 'Nathaly',
            title: 'Viagem',
            description: null,
            eventDate: '2026-06-12',
            locationName: 'Campos do Jordão',
            lat: -22.739,
            lng: -45.591,
            media: [],
            createdAt: '2026-12-28T12:00:00.000Z',
          },
        ],
      });
      expect(validShowcase.posts[0].authorDisplayName).toBe('Thiago');

      // Ensure private avatar fields are rejected on public schemas
      expect(() =>
        publicPostDtoSchema.parse({
          id: 'p1',
          authorDisplayName: 'Thiago',
          avatarUrl: '/api/media/secret-avatar',
          content: 'Leak',
          media: [],
          likeCount: 0,
          likedByMe: false,
          createdAt: '2026-12-28T12:00:00.000Z',
        }),
      ).toThrow();

      expect(() =>
        publicTimelineItemDtoSchema.parse({
          id: 't1',
          authorDisplayName: 'Nathaly',
          activeFrame: { id: 'f1' },
          title: 'Leak',
          description: null,
          eventDate: '2026-06-12',
          locationName: null,
          lat: null,
          lng: null,
          media: [],
          createdAt: '2026-12-28T12:00:00.000Z',
        }),
      ).toThrow();
    });
  });
});
