import { z } from 'zod';
import { usernameSchema } from './auth.js';
import { MAX_SAVED_PLACES } from './constants.js';
import { mediaAttachmentSchema } from './memories.js';

const EARTH_MEAN_RADIUS_METERS = 6_371_000;

/* -------------------------------------------------------------------------- */
/* Geodesic Helpers                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Computes great-circle distance in meters between two WGS84 coordinates
 * using the haversine formula with mean Earth radius 6,371,000 m.
 */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const radLat1 = toRad(lat1);
  const radLat2 = toRad(lat2);

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);
  const a =
    sinHalfLat * sinHalfLat +
    Math.cos(radLat1) * Math.cos(radLat2) * sinHalfLng * sinHalfLng;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));

  return EARTH_MEAN_RADIUS_METERS * c;
}

/* -------------------------------------------------------------------------- */
/* Web Push & Quick Notifications                                             */
/* -------------------------------------------------------------------------- */

export const quickNotificationIconSchema = z.enum([
  'heart',
  'sparkles',
  'phone',
  'message',
  'sun',
  'moon',
  'coffee',
  'flame',
]);
export type QuickNotificationIcon = z.infer<typeof quickNotificationIconSchema>;

const pushEndpointSchema = z
  .string()
  .trim()
  .url('Endpoint de push inválido')
  .max(2048)
  .refine((url) => {
    try {
      const parsed = new URL(url);
      return (
        parsed.protocol === 'https:' ||
        (parsed.protocol === 'http:' &&
          (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))
      );
    } catch {
      return false;
    }
  }, 'Endpoint de push deve usar HTTPS');

export const pushSubscriptionInputSchema = z.object({
  endpoint: pushEndpointSchema,
  keys: z.object({
    p256dh: z.string().min(1).max(512),
    auth: z.string().min(1).max(256),
  }),
  deviceLabel: z.string().trim().max(80).nullable().optional(),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionInputSchema>;

export const unsubscribePushInputSchema = z.object({
  endpoint: pushEndpointSchema,
});
export type UnsubscribePushInput = z.infer<typeof unsubscribePushInputSchema>;

export const createQuickNotificationSchema = z.object({
  title: z.string().trim().min(1).max(80),
  body: z.string().trim().min(1).max(240),
  icon: quickNotificationIconSchema.default('heart'),
  sortOrder: z.number().int().min(0).default(0),
});
export type CreateQuickNotificationInput = z.infer<
  typeof createQuickNotificationSchema
>;

export const updateQuickNotificationSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  body: z.string().trim().min(1).max(240).optional(),
  icon: quickNotificationIconSchema.optional(),
  sortOrder: z.number().int().min(0).optional(),
});
export type UpdateQuickNotificationInput = z.infer<
  typeof updateQuickNotificationSchema
>;

export const sendCustomNotificationSchema = z.object({
  title: z.string().trim().min(1).max(80),
  body: z.string().trim().min(1).max(240),
});
export type SendCustomNotificationInput = z.infer<
  typeof sendCustomNotificationSchema
>;

export const quickNotificationDtoSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  body: z.string().min(1),
  icon: quickNotificationIconSchema,
  sortOrder: z.number().int().min(0),
});
export type QuickNotificationDto = z.infer<typeof quickNotificationDtoSchema>;

/**
 * Four deterministic default quick-send notification presets.
 * Fixed RFC-4122 UUIDs ensure PostgreSQL uuid PK compatibility and idempotent seeding.
 */
export const DEFAULT_QUICK_NOTIFICATIONS: readonly QuickNotificationDto[] = [
  {
    id: '00000000-0000-4000-b000-000000000001',
    title: 'Tô com saudade',
    body: 'Passando para lembrar que estou com saudade de você.',
    icon: 'heart',
    sortOrder: 0,
  },
  {
    id: '00000000-0000-4000-b000-000000000002',
    title: 'Te amo',
    body: 'Só queria te dizer que te amo muito.',
    icon: 'sparkles',
    sortOrder: 1,
  },
  {
    id: '00000000-0000-4000-b000-000000000003',
    title: 'Pensando em você',
    body: 'Você passou pela minha cabeça agora e abriu um sorriso.',
    icon: 'sun',
    sortOrder: 2,
  },
  {
    id: '00000000-0000-4000-b000-000000000004',
    title: 'Me liga quando puder',
    body: 'Quando tiver um minutinho livre, me chama ou liga?',
    icon: 'phone',
    sortOrder: 3,
  },
] as const;

export const notificationLogDtoSchema = z.object({
  id: z.string().min(1),
  senderId: z.string().min(1).nullable(),
  senderUsername: usernameSchema.nullable(),
  senderDisplayName: z.string().nullable(),
  recipientId: z.string().min(1),
  recipientUsername: usernameSchema,
  recipientDisplayName: z.string().min(1),
  title: z.string(),
  body: z.string(),
  category: z.string().min(1),
  deepLink: z.string().min(1),
  createdAt: z.string(),
});
export type NotificationLogDto = z.infer<typeof notificationLogDtoSchema>;

/* -------------------------------------------------------------------------- */
/* Private 1:1 Couple Chat                                                    */
/* -------------------------------------------------------------------------- */

export const chatSenderSchema = z.object({
  id: z.string().min(1),
  username: usernameSchema,
  displayName: z.string().min(1),
});
export type ChatSender = z.infer<typeof chatSenderSchema>;

export const createChatMessageSchema = z
  .object({
    body: z.string().trim().max(4000).default(''),
    mediaIds: z.array(z.string().min(1)).max(10).default([]),
  })
  .refine((data) => data.body.length > 0 || data.mediaIds.length > 0, {
    message: 'Mensagem precisa de texto ou pelo menos uma foto',
  });
export type CreateChatMessageInput = z.infer<typeof createChatMessageSchema>;

export const chatMessageDtoSchema = z.object({
  id: z.string().min(1),
  sender: chatSenderSchema,
  body: z.string(),
  media: z.array(mediaAttachmentSchema),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});
export type ChatMessageDto = z.infer<typeof chatMessageDtoSchema>;

export const chatMediaItemDtoSchema = z.object({
  id: z.string().min(1),
  messageId: z.string().min(1),
  url: z.string().min(1),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  sender: chatSenderSchema,
  createdAt: z.string(),
});
export type ChatMediaItemDto = z.infer<typeof chatMediaItemDtoSchema>;

/* -------------------------------------------------------------------------- */
/* Saved Places, Live Location & OwnTracks Payloads                           */
/* -------------------------------------------------------------------------- */

export const placeColorSchema = z.enum(['pink', 'blue', 'green']);
export type PlaceColor = z.infer<typeof placeColorSchema>;

export const createSavedPlaceSchema = z.object({
  name: z.string().trim().min(1).max(80),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  radiusMeters: z.number().int().min(50).max(2000).default(150),
  notifyEnter: z.boolean().default(true),
  notifyExit: z.boolean().default(true),
  color: placeColorSchema.default('pink'),
});
export type CreateSavedPlaceInput = z.infer<typeof createSavedPlaceSchema>;

export const updateSavedPlaceSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
  radiusMeters: z.number().int().min(50).max(2000).optional(),
  notifyEnter: z.boolean().optional(),
  notifyExit: z.boolean().optional(),
  color: placeColorSchema.optional(),
});
export type UpdateSavedPlaceInput = z.infer<typeof updateSavedPlaceSchema>;

export const savedPlaceDtoSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusMeters: z.number().int().min(50).max(2000),
  notifyEnter: z.boolean(),
  notifyExit: z.boolean(),
  color: placeColorSchema,
  createdAt: z.string(),
});
export type SavedPlaceDto = z.infer<typeof savedPlaceDtoSchema>;

export const updateLocationSharingSchema = z.object({
  sharingPaused: z.boolean(),
});
export type UpdateLocationSharingInput = z.infer<
  typeof updateLocationSharingSchema
>;

export const partnerLocationDtoSchema = z.object({
  userId: z.string().min(1),
  username: usernameSchema,
  displayName: z.string().min(1),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
  accuracy: z.number().nonnegative().nullable(),
  battery: z.number().int().min(0).max(100).nullable(),
  recordedAt: z.string().nullable(),
  sharingPaused: z.boolean(),
  insidePlaceIds: z.array(z.string().min(1)),
  insidePlaceNames: z.array(z.string().min(1)),
  updatedAt: z.string().nullable(),
});
export type PartnerLocationDto = z.infer<typeof partnerLocationDtoSchema>;

export const locationOverviewDtoSchema = z.object({
  partners: z.array(partnerLocationDtoSchema),
  distanceMeters: z.number().nonnegative().nullable(),
  savedPlaces: z.array(savedPlaceDtoSchema),
  maxSavedPlaces: z.number().int().positive().default(MAX_SAVED_PLACES),
});
export type LocationOverviewDto = z.infer<typeof locationOverviewDtoSchema>;

export const owntracksLocationSchema = z.object({
  _type: z.literal('location'),
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
  acc: z.number().finite().nonnegative().optional(),
  /** Percentage 0..100, or -1 when iOS/Android OwnTracks reports unknown battery level. */
  batt: z.number().finite().min(-1).max(100).optional(),
  tst: z.number().finite().int().positive().optional(),
  vel: z.number().finite().optional(),
});
export type OwnTracksLocationPayload = z.infer<typeof owntracksLocationSchema>;

export const owntracksTransitionSchema = z.object({
  _type: z.literal('transition'),
  event: z.enum(['enter', 'leave']),
  lat: z.number().finite().min(-90).max(90).optional(),
  lon: z.number().finite().min(-180).max(180).optional(),
  acc: z.number().finite().nonnegative().optional(),
  tst: z.number().finite().int().positive().optional(),
  desc: z.string().optional(),
  rid: z.string().optional(),
  wtst: z.number().finite().int().nonnegative().optional(),
});
export type OwnTracksTransitionPayload = z.infer<
  typeof owntracksTransitionSchema
>;

/* -------------------------------------------------------------------------- */
/* WebSocket Event Contracts                                                  */
/* -------------------------------------------------------------------------- */

export const wsClientEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('ping'),
  }),
  z.object({
    type: z.literal('chat_focus'),
    focused: z.boolean(),
  }),
  z.object({
    type: z.literal('typing'),
    isTyping: z.boolean(),
  }),
]);
export type WsClientEvent = z.infer<typeof wsClientEventSchema>;

export const wsServerEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('pong'),
  }),
  z.object({
    type: z.literal('chat_message'),
    message: chatMessageDtoSchema,
  }),
  z.object({
    type: z.literal('chat_read'),
    readerUsername: usernameSchema,
    readAt: z.string(),
  }),
  z.object({
    type: z.literal('chat_typing'),
    username: usernameSchema,
    isTyping: z.boolean(),
  }),
  z.object({
    type: z.literal('notification_received'),
    notification: notificationLogDtoSchema,
  }),
  z.object({
    type: z.literal('location_update'),
    partner: partnerLocationDtoSchema,
    distanceMeters: z.number().nonnegative().nullable(),
  }),
]);
export type WsServerEvent = z.infer<typeof wsServerEventSchema>;
