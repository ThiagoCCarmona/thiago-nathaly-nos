import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QUICK_NOTIFICATIONS,
  MAX_SAVED_PLACES,
  chatMediaItemDtoSchema,
  chatMessageDtoSchema,
  createChatMessageSchema,
  createQuickNotificationSchema,
  createSavedPlaceSchema,
  haversineMeters,
  locationOverviewDtoSchema,
  notificationLogDtoSchema,
  owntracksLocationSchema,
  owntracksTransitionSchema,
  partnerLocationDtoSchema,
  placeColorSchema,
  pushSubscriptionInputSchema,
  quickNotificationDtoSchema,
  quickNotificationIconSchema,
  savedPlaceDtoSchema,
  sendCustomNotificationSchema,
  updateLocationSharingSchema,
  updateQuickNotificationSchema,
  updateSavedPlaceSchema,
  wsClientEventSchema,
  wsServerEventSchema,
} from './index.js';

describe('@nos/shared Phase 2 realtime, push, chat & location contracts', () => {
  describe('haversineMeters', () => {
    it('returns 0 for identical coordinates', () => {
      expect(haversineMeters(-23.55052, -46.633308, -23.55052, -46.633308)).toBe(0);
      expect(haversineMeters(0, 0, 0, 0)).toBe(0);
    });

    it('returns ~111,195 m for 1 degree of latitude along a meridian', () => {
      const meters = haversineMeters(0, 0, 1, 0);
      expect(meters).toBeGreaterThan(111_190);
      expect(meters).toBeLessThan(111_200);
    });

    it('computes known São Paulo landmark distance (Praça da Sé to MASP ~2.6 km) symmetrically', () => {
      const seToMasp = haversineMeters(-23.55052, -46.633308, -23.561414, -46.655882);
      const maspToSe = haversineMeters(-23.561414, -46.655882, -23.55052, -46.633308);
      expect(seToMasp).toBeCloseTo(maspToSe, 6);
      expect(seToMasp).toBeGreaterThan(2_550);
      expect(seToMasp).toBeLessThan(2_650);
    });

    it('handles antipodal coordinates without NaN', () => {
      const meters = haversineMeters(0, 0, 0, 180);
      expect(Number.isFinite(meters)).toBe(true);
      expect(meters).toBeCloseTo(Math.PI * 6_371_000, 1);
    });
  });

  describe('push & quick notification contracts', () => {
    it('exposes valid icon keys with zero emojis and 4 deterministic DEFAULT_QUICK_NOTIFICATIONS', () => {
      expect(quickNotificationIconSchema.options).toEqual([
        'heart',
        'sparkles',
        'phone',
        'message',
        'sun',
        'moon',
        'coffee',
        'flame',
      ]);

      expect(DEFAULT_QUICK_NOTIFICATIONS).toHaveLength(4);
      const ids = new Set(DEFAULT_QUICK_NOTIFICATIONS.map((p) => p.id));
      expect(ids.size).toBe(4);

      expect(DEFAULT_QUICK_NOTIFICATIONS.map((p) => p.id)).toEqual([
        '00000000-0000-4000-b000-000000000001',
        '00000000-0000-4000-b000-000000000002',
        '00000000-0000-4000-b000-000000000003',
        '00000000-0000-4000-b000-000000000004',
      ]);

      expect(DEFAULT_QUICK_NOTIFICATIONS.map((p) => p.icon)).toEqual([
        'heart',
        'sparkles',
        'sun',
        'phone',
      ]);

      for (const preset of DEFAULT_QUICK_NOTIFICATIONS) {
        const parsed = quickNotificationDtoSchema.parse(preset);
        expect(parsed.id).toBe(preset.id);
        expect(quickNotificationIconSchema.safeParse(parsed.icon).success).toBe(true);
      }
    });

    it('validates push subscription, quick preset CRUD, custom notification, and log schemas', () => {
      const sub = pushSubscriptionInputSchema.parse({
        endpoint: 'https://web.push.apple.com/QAbc123',
        keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        deviceLabel: 'iPhone 17 Pro',
      });
      expect(sub.deviceLabel).toBe('iPhone 17 Pro');

      expect(() =>
        pushSubscriptionInputSchema.parse({
          endpoint: 'not-a-url',
          keys: { p256dh: 'k', auth: 'a' },
        }),
      ).toThrow();

      expect(() =>
        pushSubscriptionInputSchema.parse({
          endpoint: 'javascript:alert(1)',
          keys: { p256dh: 'k', auth: 'a' },
        }),
      ).toThrow();

      expect(
        pushSubscriptionInputSchema.parse({
          endpoint: 'http://localhost:8080/push',
          keys: { p256dh: 'k', auth: 'a' },
        }).endpoint,
      ).toBe('http://localhost:8080/push');

      expect(
        pushSubscriptionInputSchema.parse({
          endpoint: 'http://127.0.0.1:8080/push',
          keys: { p256dh: 'k', auth: 'a' },
        }).endpoint,
      ).toBe('http://127.0.0.1:8080/push');

      expect(() =>
        pushSubscriptionInputSchema.parse({
          endpoint: 'http://localhost.evil.com/push',
          keys: { p256dh: 'k', auth: 'a' },
        }),
      ).toThrow();

      expect(() =>
        pushSubscriptionInputSchema.parse({
          endpoint: 'http://example.com/push',
          keys: { p256dh: 'k', auth: 'a' },
        }),
      ).toThrow();

      const created = createQuickNotificationSchema.parse({
        title: '  Café juntos  ',
        body: '  Bora tomar um café?  ',
      });
      expect(created).toEqual({
        title: 'Café juntos',
        body: 'Bora tomar um café?',
        icon: 'heart',
        sortOrder: 0,
      });

      expect(() =>
        createQuickNotificationSchema.parse({
          title: '   ',
          body: 'Corpo válido',
        }),
      ).toThrow();

      expect(updateQuickNotificationSchema.parse({ icon: 'coffee', sortOrder: 2 })).toEqual({
        icon: 'coffee',
        sortOrder: 2,
      });

      expect(
        sendCustomNotificationSchema.parse({
          title: 'Recado',
          body: 'Cheguei bem!',
        }),
      ).toEqual({ title: 'Recado', body: 'Cheguei bem!' });

      expect(() =>
        sendCustomNotificationSchema.parse({ title: 'Recado', body: '   ' }),
      ).toThrow();

      const log = notificationLogDtoSchema.parse({
        id: 'log-1',
        senderId: 'u-thiago',
        senderUsername: 'thiago',
        senderDisplayName: 'Thiago',
        recipientId: 'u-nathaly',
        recipientUsername: 'nathaly',
        recipientDisplayName: 'Nathaly',
        title: 'Te amo',
        body: 'Só passando para lembrar.',
        category: 'quick',
        deepLink: '/app',
        createdAt: '2026-12-28T20:00:00.000Z',
      });
      expect(log.recipientUsername).toBe('nathaly');

      const systemLog = notificationLogDtoSchema.parse({
        id: 'log-2',
        senderId: null,
        senderUsername: null,
        senderDisplayName: null,
        recipientId: 'u-thiago',
        recipientUsername: 'thiago',
        recipientDisplayName: 'Thiago',
        title: 'Nathaly chegou em Casa',
        body: 'Entrada registrada.',
        category: 'location',
        deepLink: '/app/mapa',
        createdAt: '2026-12-28T20:05:00.000Z',
      });
      expect(systemLog.senderId).toBeNull();
    });
  });

  describe('chat contracts', () => {
    it('enforces non-empty trimmed body OR at least one photo (max 10)', () => {
      expect(() =>
        createChatMessageSchema.parse({ body: '   ', mediaIds: [] }),
      ).toThrow();
      expect(() => createChatMessageSchema.parse({})).toThrow();

      const textOnly = createChatMessageSchema.parse({ body: '  Oi amor  ' });
      expect(textOnly).toEqual({ body: 'Oi amor', mediaIds: [] });

      const photoOnly = createChatMessageSchema.parse({
        body: '   ',
        mediaIds: ['m-1'],
      });
      expect(photoOnly).toEqual({ body: '', mediaIds: ['m-1'] });

      expect(() =>
        createChatMessageSchema.parse({
          body: 'Muitas fotos',
          mediaIds: Array.from({ length: 11 }, (_, i) => `m-${i}`),
        }),
      ).toThrow();
    });

    it('validates chatMessageDtoSchema and chatMediaItemDtoSchema', () => {
      const msg = chatMessageDtoSchema.parse({
        id: 'msg-1',
        sender: { id: 'u1', username: 'thiago', displayName: 'Thiago' },
        body: 'Olha essa foto',
        media: [{ id: 'm1', url: '/api/media/m1', width: 1200, height: 900 }],
        readAt: null,
        createdAt: '2026-12-28T20:10:00.000Z',
      });
      expect(msg.media).toHaveLength(1);

      const mediaItem = chatMediaItemDtoSchema.parse({
        id: 'm1',
        messageId: 'msg-1',
        url: '/api/media/m1',
        width: 1200,
        height: 900,
        sender: { id: 'u1', username: 'thiago', displayName: 'Thiago' },
        createdAt: '2026-12-28T20:10:00.000Z',
      });
      expect(mediaItem.messageId).toBe('msg-1');
    });
  });

  describe('saved places, location overview & OwnTracks contracts', () => {
    it('validates place colors, radius bounds (50..2000), and lat/lng bounds', () => {
      expect(placeColorSchema.options).toEqual(['pink', 'blue', 'green']);

      const place = createSavedPlaceSchema.parse({
        name: '  Casa  ',
        lat: -23.55052,
        lng: -46.633308,
      });
      expect(place).toEqual({
        name: 'Casa',
        lat: -23.55052,
        lng: -46.633308,
        radiusMeters: 150,
        notifyEnter: true,
        notifyExit: true,
        color: 'pink',
      });

      expect(() =>
        createSavedPlaceSchema.parse({
          name: 'Muito pequeno',
          lat: -23.55,
          lng: -46.63,
          radiusMeters: 49,
        }),
      ).toThrow();

      expect(() =>
        createSavedPlaceSchema.parse({
          name: 'Muito grande',
          lat: -23.55,
          lng: -46.63,
          radiusMeters: 2001,
        }),
      ).toThrow();

      expect(() =>
        createSavedPlaceSchema.parse({
          name: 'Raio decimal',
          lat: -23.55,
          lng: -46.63,
          radiusMeters: 150.5,
        }),
      ).toThrow();

      expect(() =>
        createSavedPlaceSchema.parse({
          name: 'Lat inválida',
          lat: 91,
          lng: -46.63,
        }),
      ).toThrow();

      expect(() =>
        createSavedPlaceSchema.parse({
          name: 'Lng inválida',
          lat: -23.55,
          lng: -181,
        }),
      ).toThrow();

      expect(
        updateSavedPlaceSchema.parse({ radiusMeters: 250, notifyExit: false }),
      ).toEqual({ radiusMeters: 250, notifyExit: false });

      expect(updateLocationSharingSchema.parse({ sharingPaused: true })).toEqual({
        sharingPaused: true,
      });
    });

    it('validates savedPlaceDtoSchema, partnerLocationDtoSchema, and locationOverviewDtoSchema', () => {
      const savedPlace = savedPlaceDtoSchema.parse({
        id: 'place-1',
        name: 'Casa',
        lat: -23.55052,
        lng: -46.633308,
        radiusMeters: 150,
        notifyEnter: true,
        notifyExit: true,
        color: 'green',
        createdAt: '2026-12-28T19:00:00.000Z',
      });

      const partnerActive = partnerLocationDtoSchema.parse({
        userId: 'u-nathaly',
        username: 'nathaly',
        displayName: 'Nathaly',
        lat: -23.55052,
        lng: -46.633308,
        accuracy: 12.5,
        battery: 88,
        recordedAt: '2026-12-28T20:15:00.000Z',
        sharingPaused: false,
        insidePlaceIds: ['place-1'],
        insidePlaceNames: ['Casa'],
        updatedAt: '2026-12-28T20:15:01.000Z',
      });

      const partnerPaused = partnerLocationDtoSchema.parse({
        userId: 'u-thiago',
        username: 'thiago',
        displayName: 'Thiago',
        lat: null,
        lng: null,
        accuracy: null,
        battery: null,
        recordedAt: null,
        sharingPaused: true,
        insidePlaceIds: [],
        insidePlaceNames: [],
        updatedAt: '2026-12-28T20:10:00.000Z',
      });

      const overview = locationOverviewDtoSchema.parse({
        partners: [partnerActive, partnerPaused],
        distanceMeters: null,
        savedPlaces: [savedPlace],
      });
      expect(overview.maxSavedPlaces).toBe(MAX_SAVED_PLACES);
      expect(overview.partners).toHaveLength(2);
    });

    it('validates OwnTracks location and transition payloads while stripping unknown vendor keys', () => {
      const loc = owntracksLocationSchema.parse({
        _type: 'location',
        lat: -23.55052,
        lon: -46.633308,
        acc: 15,
        batt: 92,
        tst: 1798475000,
        vel: 0,
        tid: 'NA',
        conn: 'w',
      });
      expect(loc).toEqual({
        _type: 'location',
        lat: -23.55052,
        lon: -46.633308,
        acc: 15,
        batt: 92,
        tst: 1798475000,
        vel: 0,
      });

      expect(
        owntracksLocationSchema.parse({
          _type: 'location',
          lat: -23.55052,
          lon: -46.633308,
          batt: -1,
        }).batt,
      ).toBe(-1);

      expect(() =>
        owntracksLocationSchema.parse({
          _type: 'transition',
          lat: -23.55,
          lon: -46.63,
        }),
      ).toThrow();

      const transition = owntracksTransitionSchema.parse({
        _type: 'transition',
        event: 'enter',
        lat: -23.55052,
        lon: -46.633308,
        acc: 18,
        tst: 1798475010,
        desc: 'Casa',
        rid: 'place-1',
        wtst: 1798470000,
        tid: 'NA',
      });
      expect(transition.event).toBe('enter');
      expect(transition.rid).toBe('place-1');

      expect(
        owntracksTransitionSchema.parse({
          _type: 'transition',
          event: 'enter',
          wtst: 0,
        }).wtst,
      ).toBe(0);

      expect(() =>
        owntracksTransitionSchema.parse({
          _type: 'transition',
          event: 'dwell',
        }),
      ).toThrow();
    });
  });

  describe('WebSocket event discriminated unions', () => {
    it('validates wsClientEventSchema variants and rejects invalid events', () => {
      expect(wsClientEventSchema.parse({ type: 'ping' })).toEqual({ type: 'ping' });
      expect(wsClientEventSchema.parse({ type: 'chat_focus', focused: true })).toEqual({
        type: 'chat_focus',
        focused: true,
      });
      expect(wsClientEventSchema.parse({ type: 'typing', isTyping: true })).toEqual({
        type: 'typing',
        isTyping: true,
      });

      expect(() => wsClientEventSchema.parse({ type: 'unknown' })).toThrow();
      expect(() => wsClientEventSchema.parse({ type: 'chat_focus' })).toThrow();
    });

    it('validates all wsServerEventSchema variants and rejects unknown types', () => {
      expect(wsServerEventSchema.parse({ type: 'pong' })).toEqual({ type: 'pong' });

      expect(
        wsServerEventSchema.parse({
          type: 'chat_message',
          message: {
            id: 'msg-1',
            sender: { id: 'u1', username: 'thiago', displayName: 'Thiago' },
            body: 'Oi!',
            media: [],
            readAt: null,
            createdAt: '2026-12-28T20:20:00.000Z',
          },
        }).type,
      ).toBe('chat_message');

      expect(
        wsServerEventSchema.parse({
          type: 'chat_read',
          readerUsername: 'nathaly',
          readAt: '2026-12-28T20:21:00.000Z',
        }).type,
      ).toBe('chat_read');

      expect(
        wsServerEventSchema.parse({
          type: 'chat_typing',
          username: 'nathaly',
          isTyping: true,
        }).type,
      ).toBe('chat_typing');

      expect(
        wsServerEventSchema.parse({
          type: 'notification_received',
          notification: {
            id: 'log-1',
            senderId: 'u1',
            senderUsername: 'thiago',
            senderDisplayName: 'Thiago',
            recipientId: 'u2',
            recipientUsername: 'nathaly',
            recipientDisplayName: 'Nathaly',
            title: 'Tô com saudade',
            body: 'Passando para lembrar.',
            category: 'quick',
            deepLink: '/app',
            createdAt: '2026-12-28T20:22:00.000Z',
          },
        }).type,
      ).toBe('notification_received');

      expect(
        wsServerEventSchema.parse({
          type: 'location_update',
          partner: {
            userId: 'u2',
            username: 'nathaly',
            displayName: 'Nathaly',
            lat: -23.55052,
            lng: -46.633308,
            accuracy: 10,
            battery: 90,
            recordedAt: '2026-12-28T20:23:00.000Z',
            sharingPaused: false,
            insidePlaceIds: [],
            insidePlaceNames: [],
            updatedAt: '2026-12-28T20:23:01.000Z',
          },
          distanceMeters: 1250,
        }).type,
      ).toBe('location_update');

      expect(() => wsServerEventSchema.parse({ type: 'invalid_event' })).toThrow();
    });
  });
});
