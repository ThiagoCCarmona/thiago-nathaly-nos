import { randomUUID, timingSafeEqual } from 'node:crypto';
import {
  APP_DOMAIN,
  COUPLE_USERNAMES,
  MAX_SAVED_PLACES,
  haversineMeters,
  owntracksLocationSchema,
  owntracksTransitionSchema,
  usernameSchema,
  type CoupleUsername,
  type CreateSavedPlaceInput,
  type LocationOverviewDto,
  type PartnerLocationDto,
  type PlaceColor,
  type SavedPlaceDto,
  type UpdateSavedPlaceInput,
} from '@nos/shared';
import { and, asc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { AppEnv } from '../config/env.js';
import type { AppDatabase } from '../db/client.js';
import {
  locationHistory,
  locationStates,
  savedPlaces,
  users,
  type LocationTransitionEntry,
} from '../db/schema.js';
import { hashToken } from '../lib/crypto.js';
import { isUuid } from './media.service.js';
import type { PushService } from './push.service.js';
import type { RealtimeHub } from './realtime.hub.js';

export const GEOFENCE_MAX_ACCURACY_METERS = 100;
export const GEOFENCE_EXIT_HYSTERESIS_METERS = 35;
export const GEOFENCE_COOLDOWN_MS = 3 * 60 * 1000;
export const LOCATION_HISTORY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const LOCATION_DEEP_LINK = '/app/mapa';
const OWNTRACKS_INGEST_URL = `https://${APP_DOMAIN}/api/location/owntracks`;

export class LocationValidationError extends Error {
  readonly statusCode: 400;

  constructor(message: string) {
    super(message);
    this.name = 'LocationValidationError';
    this.statusCode = 400;
  }
}

export class LocationNotFoundError extends Error {
  readonly statusCode: 404;

  constructor(message: string) {
    super(message);
    this.name = 'LocationNotFoundError';
    this.statusCode = 404;
  }
}

export class LocationConfigError extends Error {
  readonly statusCode: 503;

  constructor(message: string) {
    super(message);
    this.name = 'LocationConfigError';
    this.statusCode = 503;
  }
}

export interface OwnTracksWaypoint {
  _type: 'waypoint';
  desc: string;
  lat: number;
  lon: number;
  rad: number;
  rid: string;
  tst: number;
}

export interface OwnTracksSetWaypointsCommand {
  _type: 'cmd';
  action: 'setWaypoints';
  waypoints: {
    _type: 'waypoints';
    waypoints: OwnTracksWaypoint[];
  };
}

export interface OwnTracksReportLocationCommand {
  _type: 'cmd';
  action: 'reportLocation';
}

export type OwnTracksRemoteCommand =
  | OwnTracksSetWaypointsCommand
  | OwnTracksReportLocationCommand;

export interface LocationUserRecord {
  id: string;
  username: CoupleUsername;
  displayName: string;
}

export interface SavedPlaceRecord {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  notifyEnter: boolean;
  notifyExit: boolean;
  color: PlaceColor;
  createdAt: Date;
}

export interface LocationStateRecord {
  userId: string;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  battery: number | null;
  recordedAt: Date | null;
  sharingPaused: boolean;
  insidePlaceIdsJson: string[];
  lastTransitionJson: Record<string, LocationTransitionEntry>;
  updatedAt: Date;
}

export interface LocationHistoryInsert {
  userId: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  battery: number | null;
  recordedAt: Date;
}

export interface PendingCommandFlags {
  pendingWaypointsSync: boolean;
  pendingLocationRequest: boolean;
}

export interface DrainedPendingCommands extends PendingCommandFlags {
  savedPlaces: SavedPlaceRecord[];
}

export interface LocationStateMutation {
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  battery: number | null;
  recordedAt: Date | null;
  insidePlaceIdsJson: string[];
  lastTransitionJson: Record<string, LocationTransitionEntry>;
  updatedAt: Date;
}

export interface LocationUpdateContext {
  state: LocationStateRecord | null;
  places: SavedPlaceRecord[];
}

export interface LocationUpdateResult<T> {
  historyEntry?: LocationHistoryInsert;
  pruneHistoryBefore?: Date;
  stateUpdate?: LocationStateMutation;
  output: T;
}

export interface LocationRepository {
  listCoupleUsers(): Promise<LocationUserRecord[]>;
  findUserByUsername(
    username: CoupleUsername,
  ): Promise<LocationUserRecord | null>;
  listLocationStates(): Promise<LocationStateRecord[]>;
  /**
   * Executes a per-user locked read-modify-write inside a DB transaction
   * (locking `users` row `FOR UPDATE` first). Never overwrites `sharingPaused`.
   */
  applyLocationUpdate<T>(
    userId: string,
    mutate: (ctx: LocationUpdateContext) => LocationUpdateResult<T>,
  ): Promise<T>;
  /**
   * Atomically updates only `sharingPaused` (and `updatedAt`) under the same
   * per-user `users` row `FOR UPDATE` lock so concurrent GPS pings cannot clobber it.
   */
  updateSharingPaused(
    userId: string,
    paused: boolean,
    updatedAt: Date,
  ): Promise<LocationStateRecord>;
  listSavedPlaces(): Promise<SavedPlaceRecord[]>;
  findSavedPlaceById(id: string): Promise<SavedPlaceRecord | null>;
  createSavedPlace(
    input: CreateSavedPlaceInput,
    maxPlaces: number,
  ): Promise<SavedPlaceRecord>;
  updateSavedPlace(
    id: string,
    input: UpdateSavedPlaceInput,
  ): Promise<SavedPlaceRecord | null>;
  deleteSavedPlace(id: string): Promise<boolean>;
  setPendingLocationRequest(username: CoupleUsername): Promise<boolean>;
  drainPendingCommands(userId: string): Promise<DrainedPendingCommands>;
}

export interface LocationLogger {
  warn(message: string, meta?: Record<string, unknown>): void;
}

export interface LocationServiceOptions {
  env: Pick<
    AppEnv,
    'NODE_ENV' | 'OWNTRACKS_TOKEN_THIAGO' | 'OWNTRACKS_TOKEN_NATHALY'
  >;
  realtimeHub?: RealtimeHub;
  pushService?: Pick<PushService, 'notifyPartner'>;
  logger?: LocationLogger;
  now?: () => Date;
}

export interface LocationService {
  authenticateOwntracksToken(
    rawToken: string,
    expectedUsername?: CoupleUsername,
  ): CoupleUsername | null;
  ingestOwntracksPayload(
    username: CoupleUsername,
    payload: unknown,
    now?: Date,
  ): Promise<OwnTracksRemoteCommand[]>;
  getOverview(): Promise<LocationOverviewDto>;
  createSavedPlace(input: CreateSavedPlaceInput): Promise<SavedPlaceDto>;
  updateSavedPlace(
    id: string,
    input: UpdateSavedPlaceInput,
  ): Promise<SavedPlaceDto | null>;
  deleteSavedPlace(id: string): Promise<boolean>;
  requestPartnerRefresh(requesterUsername: CoupleUsername): Promise<void>;
  setSharingPaused(username: CoupleUsername, paused: boolean): Promise<void>;
  buildOtrcConfig(username: CoupleUsername): Record<string, unknown>;
}

function parseCoupleUsername(value: string): CoupleUsername {
  const parsed = usernameSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`Invalid couple username in location record: ${value}`);
  }
  return parsed.data;
}

function coupleSortIndex(username: CoupleUsername): number {
  return username === 'thiago' ? 0 : 1;
}

function normalizeBattery(batt: number | undefined): number | null {
  if (batt === undefined || batt < 0) {
    return null;
  }
  return Math.min(100, Math.round(batt));
}

function toSavedPlaceDto(record: SavedPlaceRecord): SavedPlaceDto {
  return {
    id: record.id,
    name: record.name,
    lat: record.lat,
    lng: record.lng,
    radiusMeters: record.radiusMeters,
    notifyEnter: record.notifyEnter,
    notifyExit: record.notifyExit,
    color: record.color,
    createdAt: record.createdAt.toISOString(),
  };
}

function toOwnTracksWaypoint(place: SavedPlaceRecord): OwnTracksWaypoint {
  return {
    _type: 'waypoint',
    desc: place.name,
    lat: place.lat,
    lon: place.lng,
    rad: place.radiusMeters,
    rid: place.id,
    tst: Math.floor(place.createdAt.getTime() / 1000),
  };
}

function defaultState(userId: string, now: Date): LocationStateRecord {
  return {
    userId,
    lat: null,
    lng: null,
    accuracy: null,
    battery: null,
    recordedAt: null,
    sharingPaused: false,
    insidePlaceIdsJson: [],
    lastTransitionJson: {},
    updatedAt: now,
  };
}

function toPartnerLocationDto(
  user: LocationUserRecord,
  state: LocationStateRecord | undefined,
  activePlaceNamesById: Map<string, string>,
): PartnerLocationDto {
  if (!state) {
    return {
      userId: user.id,
      username: user.username,
      displayName: user.displayName,
      lat: null,
      lng: null,
      accuracy: null,
      battery: null,
      recordedAt: null,
      sharingPaused: false,
      insidePlaceIds: [],
      insidePlaceNames: [],
      updatedAt: null,
    };
  }

  if (state.sharingPaused) {
    return {
      userId: user.id,
      username: user.username,
      displayName: user.displayName,
      lat: null,
      lng: null,
      accuracy: null,
      battery: null,
      recordedAt: state.recordedAt ? state.recordedAt.toISOString() : null,
      sharingPaused: true,
      insidePlaceIds: [],
      insidePlaceNames: [],
      updatedAt: state.updatedAt.toISOString(),
    };
  }

  const insidePlaceIds: string[] = [];
  const insidePlaceNames: string[] = [];
  for (const placeId of state.insidePlaceIdsJson) {
    const placeName = activePlaceNamesById.get(placeId);
    if (placeName !== undefined) {
      insidePlaceIds.push(placeId);
      insidePlaceNames.push(placeName);
    }
  }

  return {
    userId: user.id,
    username: user.username,
    displayName: user.displayName,
    lat: state.lat,
    lng: state.lng,
    accuracy: state.accuracy,
    battery: state.battery,
    recordedAt: state.recordedAt ? state.recordedAt.toISOString() : null,
    sharingPaused: false,
    insidePlaceIds,
    insidePlaceNames,
    updatedAt: state.updatedAt.toISOString(),
  };
}

function computeDistanceMeters(partners: PartnerLocationDto[]): number | null {
  if (partners.length < 2) {
    return null;
  }
  const [first, second] = partners;
  if (
    !first ||
    !second ||
    first.sharingPaused ||
    second.sharingPaused ||
    first.lat === null ||
    first.lng === null ||
    second.lat === null ||
    second.lng === null
  ) {
    return null;
  }
  return haversineMeters(first.lat, first.lng, second.lat, second.lng);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function matchTransitionPlace(
  places: SavedPlaceRecord[],
  rid: string | undefined,
  desc: string | undefined,
): SavedPlaceRecord | null {
  if (rid !== undefined && rid.length > 0) {
    const normalizedRid = rid.toLowerCase();
    const byId = places.find(
      (place) => place.id.toLowerCase() === normalizedRid,
    );
    if (byId) {
      return byId;
    }
  }
  if (desc !== undefined) {
    const normalizedDesc = desc.trim().toLowerCase();
    if (normalizedDesc.length > 0) {
      const byName = places.find(
        (place) => place.name.trim().toLowerCase() === normalizedDesc,
      );
      if (byName) {
        return byName;
      }
    }
  }
  return null;
}

function removeDeletedPlaceFromState(
  state: LocationStateRecord,
  deletedPlaceId: string,
): { changed: boolean; insidePlaceIdsJson: string[]; lastTransitionJson: Record<string, LocationTransitionEntry> } {
  const targetLower = deletedPlaceId.toLowerCase();
  const nextInside = state.insidePlaceIdsJson.filter(
    (id) => id.toLowerCase() !== targetLower,
  );
  let changed = nextInside.length !== state.insidePlaceIdsJson.length;

  const nextTransitions: Record<string, LocationTransitionEntry> = {};
  for (const [key, entry] of Object.entries(state.lastTransitionJson)) {
    if (key.toLowerCase() === targetLower) {
      changed = true;
      continue;
    }
    nextTransitions[key] = entry;
  }

  return {
    changed,
    insidePlaceIdsJson: nextInside,
    lastTransitionJson: nextTransitions,
  };
}

function isInCooldown(
  lastTransition: LocationTransitionEntry | undefined,
  nowMs: number,
): boolean {
  if (!lastTransition) {
    return false;
  }
  const lastMs = Date.parse(lastTransition.at);
  if (!Number.isFinite(lastMs)) {
    return false;
  }
  return nowMs - lastMs < GEOFENCE_COOLDOWN_MS;
}

function digestMatches(
  candidateDigest: Buffer,
  expectedDigest: Buffer | null,
): boolean {
  if (!expectedDigest || candidateDigest.length !== expectedDigest.length) {
    return false;
  }
  return timingSafeEqual(candidateDigest, expectedDigest);
}

/** PostgreSQL-backed LocationRepository powered by Drizzle ORM. */
export function createPgLocationRepository(
  db: AppDatabase,
): LocationRepository {
  return {
    async listCoupleUsers(): Promise<LocationUserRecord[]> {
      const rows = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
        })
        .from(users)
        .where(inArray(users.username, [...COUPLE_USERNAMES]));

      return rows
        .map((row) => ({
          id: row.id,
          username: parseCoupleUsername(row.username),
          displayName: row.displayName,
        }))
        .sort(
          (a, b) => coupleSortIndex(a.username) - coupleSortIndex(b.username),
        );
    },

    async findUserByUsername(
      username: CoupleUsername,
    ): Promise<LocationUserRecord | null> {
      const [row] = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
        })
        .from(users)
        .where(eq(users.username, username))
        .limit(1);

      if (!row) {
        return null;
      }
      return {
        id: row.id,
        username: parseCoupleUsername(row.username),
        displayName: row.displayName,
      };
    },

    async listLocationStates(): Promise<LocationStateRecord[]> {
      const rows = await db.select().from(locationStates);
      return rows.map((row) => ({
        userId: row.userId,
        lat: row.lat,
        lng: row.lng,
        accuracy: row.accuracy,
        battery: row.battery,
        recordedAt: row.recordedAt,
        sharingPaused: row.sharingPaused,
        insidePlaceIdsJson: row.insidePlaceIdsJson,
        lastTransitionJson: row.lastTransitionJson,
        updatedAt: row.updatedAt,
      }));
    },

    async applyLocationUpdate<T>(
      userId: string,
      mutate: (ctx: LocationUpdateContext) => LocationUpdateResult<T>,
    ): Promise<T> {
      return db.transaction(async (tx) => {
        await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, userId))
          .for('update')
          .limit(1);

        const [stateRow] = await tx
          .select()
          .from(locationStates)
          .where(eq(locationStates.userId, userId))
          .limit(1);

        const places = await tx
          .select({
            id: savedPlaces.id,
            name: savedPlaces.name,
            lat: savedPlaces.lat,
            lng: savedPlaces.lng,
            radiusMeters: savedPlaces.radiusMeters,
            notifyEnter: savedPlaces.notifyEnter,
            notifyExit: savedPlaces.notifyExit,
            color: savedPlaces.color,
            createdAt: savedPlaces.createdAt,
          })
          .from(savedPlaces)
          .orderBy(asc(savedPlaces.createdAt), asc(savedPlaces.id));

        const state: LocationStateRecord | null = stateRow
          ? {
              userId: stateRow.userId,
              lat: stateRow.lat,
              lng: stateRow.lng,
              accuracy: stateRow.accuracy,
              battery: stateRow.battery,
              recordedAt: stateRow.recordedAt,
              sharingPaused: stateRow.sharingPaused,
              insidePlaceIdsJson: stateRow.insidePlaceIdsJson,
              lastTransitionJson: stateRow.lastTransitionJson,
              updatedAt: stateRow.updatedAt,
            }
          : null;

        const result = mutate({ state, places });

        if (result.historyEntry) {
          await tx.insert(locationHistory).values({
            id: randomUUID(),
            userId: result.historyEntry.userId,
            lat: result.historyEntry.lat,
            lng: result.historyEntry.lng,
            accuracy: result.historyEntry.accuracy,
            battery: result.historyEntry.battery,
            recordedAt: result.historyEntry.recordedAt,
          });
        }

        if (result.pruneHistoryBefore) {
          await tx
            .delete(locationHistory)
            .where(
              and(
                eq(locationHistory.userId, userId),
                lt(locationHistory.recordedAt, result.pruneHistoryBefore),
              ),
            );
        }

        if (result.stateUpdate) {
          const update = result.stateUpdate;
          // Intentionally omit `sharingPaused` from onConflictDoUpdate so pings never clobber privacy state.
          await tx
            .insert(locationStates)
            .values({
              userId,
              lat: update.lat,
              lng: update.lng,
              accuracy: update.accuracy,
              battery: update.battery,
              recordedAt: update.recordedAt,
              sharingPaused: false,
              insidePlaceIdsJson: update.insidePlaceIdsJson,
              lastTransitionJson: update.lastTransitionJson,
              updatedAt: update.updatedAt,
            })
            .onConflictDoUpdate({
              target: locationStates.userId,
              set: {
                lat: update.lat,
                lng: update.lng,
                accuracy: update.accuracy,
                battery: update.battery,
                recordedAt: update.recordedAt,
                insidePlaceIdsJson: update.insidePlaceIdsJson,
                lastTransitionJson: update.lastTransitionJson,
                updatedAt: update.updatedAt,
              },
            });
        }

        return result.output;
      });
    },

    async updateSharingPaused(
      userId: string,
      paused: boolean,
      updatedAt: Date,
    ): Promise<LocationStateRecord> {
      return db.transaction(async (tx) => {
        await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, userId))
          .for('update')
          .limit(1);

        const [row] = await tx
          .insert(locationStates)
          .values({
            userId,
            sharingPaused: paused,
            insidePlaceIdsJson: [],
            lastTransitionJson: {},
            updatedAt,
          })
          .onConflictDoUpdate({
            target: locationStates.userId,
            set: {
              sharingPaused: paused,
              updatedAt,
            },
          })
          .returning();

        if (!row) {
          throw new Error('Failed to update sharingPaused state');
        }
        return {
          userId: row.userId,
          lat: row.lat,
          lng: row.lng,
          accuracy: row.accuracy,
          battery: row.battery,
          recordedAt: row.recordedAt,
          sharingPaused: row.sharingPaused,
          insidePlaceIdsJson: row.insidePlaceIdsJson,
          lastTransitionJson: row.lastTransitionJson,
          updatedAt: row.updatedAt,
        };
      });
    },

    async listSavedPlaces(): Promise<SavedPlaceRecord[]> {
      return db
        .select({
          id: savedPlaces.id,
          name: savedPlaces.name,
          lat: savedPlaces.lat,
          lng: savedPlaces.lng,
          radiusMeters: savedPlaces.radiusMeters,
          notifyEnter: savedPlaces.notifyEnter,
          notifyExit: savedPlaces.notifyExit,
          color: savedPlaces.color,
          createdAt: savedPlaces.createdAt,
        })
        .from(savedPlaces)
        .orderBy(asc(savedPlaces.createdAt), asc(savedPlaces.id));
    },

    async findSavedPlaceById(id: string): Promise<SavedPlaceRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const [row] = await db
        .select({
          id: savedPlaces.id,
          name: savedPlaces.name,
          lat: savedPlaces.lat,
          lng: savedPlaces.lng,
          radiusMeters: savedPlaces.radiusMeters,
          notifyEnter: savedPlaces.notifyEnter,
          notifyExit: savedPlaces.notifyExit,
          color: savedPlaces.color,
          createdAt: savedPlaces.createdAt,
        })
        .from(savedPlaces)
        .where(eq(savedPlaces.id, id))
        .limit(1);
      return row ?? null;
    },

    async createSavedPlace(
      input: CreateSavedPlaceInput,
      maxPlaces: number,
    ): Promise<SavedPlaceRecord> {
      return db.transaction(async (tx) => {
        // Transaction-scoped advisory lock prevents concurrent inserts from exceeding maxPlaces.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(742019)`);

        const [countRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(savedPlaces);
        if ((countRow?.count ?? 0) >= maxPlaces) {
          throw new LocationValidationError(
            `Limite máximo de ${maxPlaces} locais salvos atingido`,
          );
        }

        const [created] = await tx
          .insert(savedPlaces)
          .values({
            id: randomUUID(),
            name: input.name,
            lat: input.lat,
            lng: input.lng,
            radiusMeters: input.radiusMeters,
            notifyEnter: input.notifyEnter,
            notifyExit: input.notifyExit,
            color: input.color,
          })
          .returning({
            id: savedPlaces.id,
            name: savedPlaces.name,
            lat: savedPlaces.lat,
            lng: savedPlaces.lng,
            radiusMeters: savedPlaces.radiusMeters,
            notifyEnter: savedPlaces.notifyEnter,
            notifyExit: savedPlaces.notifyExit,
            color: savedPlaces.color,
            createdAt: savedPlaces.createdAt,
          });

        if (!created) {
          throw new Error('Failed to create saved place');
        }

        // Lock couple users in deterministic id order to avoid deadlocks across concurrent mutations.
        await tx
          .select({ id: users.id })
          .from(users)
          .where(inArray(users.username, [...COUPLE_USERNAMES]))
          .orderBy(asc(users.id))
          .for('update');

        await tx
          .update(users)
          .set({ pendingWaypointsSync: true })
          .where(inArray(users.username, [...COUPLE_USERNAMES]));

        return created;
      });
    },

    async updateSavedPlace(
      id: string,
      input: UpdateSavedPlaceInput,
    ): Promise<SavedPlaceRecord | null> {
      if (!isUuid(id)) {
        return null;
      }

      const updates: Partial<typeof savedPlaces.$inferInsert> = {};
      if (input.name !== undefined) updates.name = input.name;
      if (input.lat !== undefined) updates.lat = input.lat;
      if (input.lng !== undefined) updates.lng = input.lng;
      if (input.radiusMeters !== undefined)
        updates.radiusMeters = input.radiusMeters;
      if (input.notifyEnter !== undefined)
        updates.notifyEnter = input.notifyEnter;
      if (input.notifyExit !== undefined) updates.notifyExit = input.notifyExit;
      if (input.color !== undefined) updates.color = input.color;

      if (Object.keys(updates).length === 0) {
        return this.findSavedPlaceById(id);
      }

      return db.transaction(async (tx) => {
        const [updated] = await tx
          .update(savedPlaces)
          .set(updates)
          .where(eq(savedPlaces.id, id))
          .returning({
            id: savedPlaces.id,
            name: savedPlaces.name,
            lat: savedPlaces.lat,
            lng: savedPlaces.lng,
            radiusMeters: savedPlaces.radiusMeters,
            notifyEnter: savedPlaces.notifyEnter,
            notifyExit: savedPlaces.notifyExit,
            color: savedPlaces.color,
            createdAt: savedPlaces.createdAt,
          });

        if (!updated) {
          return null;
        }

        // Lock couple users in deterministic id order to avoid deadlocks across concurrent mutations.
        await tx
          .select({ id: users.id })
          .from(users)
          .where(inArray(users.username, [...COUPLE_USERNAMES]))
          .orderBy(asc(users.id))
          .for('update');

        await tx
          .update(users)
          .set({ pendingWaypointsSync: true })
          .where(inArray(users.username, [...COUPLE_USERNAMES]));

        return updated;
      });
    },

    async deleteSavedPlace(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }

      return db.transaction(async (tx) => {
        const [deleted] = await tx
          .delete(savedPlaces)
          .where(eq(savedPlaces.id, id))
          .returning({ id: savedPlaces.id });

        if (!deleted) {
          return false;
        }

        // Lock couple users in deterministic id order to avoid deadlocks across concurrent mutations.
        await tx
          .select({ id: users.id })
          .from(users)
          .where(inArray(users.username, [...COUPLE_USERNAMES]))
          .orderBy(asc(users.id))
          .for('update');

        await tx
          .update(users)
          .set({ pendingWaypointsSync: true })
          .where(inArray(users.username, [...COUPLE_USERNAMES]));

        const states = await tx.select().from(locationStates);
        for (const row of states) {
          const cleaned = removeDeletedPlaceFromState(row, deleted.id);
          if (cleaned.changed) {
            await tx
              .update(locationStates)
              .set({
                insidePlaceIdsJson: cleaned.insidePlaceIdsJson,
                lastTransitionJson: cleaned.lastTransitionJson,
              })
              .where(eq(locationStates.userId, row.userId));
          }
        }

        return true;
      });
    },

    async setPendingLocationRequest(username: CoupleUsername): Promise<boolean> {
      const updated = await db
        .update(users)
        .set({ pendingLocationRequest: true })
        .where(eq(users.username, username))
        .returning({ id: users.id });
      return updated.length > 0;
    },

    async drainPendingCommands(
      userId: string,
    ): Promise<DrainedPendingCommands> {
      if (!isUuid(userId)) {
        return {
          pendingWaypointsSync: false,
          pendingLocationRequest: false,
          savedPlaces: [],
        };
      }

      return db.transaction(async (tx) => {
        const [row] = await tx
          .select({
            pendingWaypointsSync: users.pendingWaypointsSync,
            pendingLocationRequest: users.pendingLocationRequest,
          })
          .from(users)
          .where(eq(users.id, userId))
          .for('update')
          .limit(1);

        if (!row) {
          return {
            pendingWaypointsSync: false,
            pendingLocationRequest: false,
            savedPlaces: [],
          };
        }

        const places = row.pendingWaypointsSync
          ? await tx
              .select({
                id: savedPlaces.id,
                name: savedPlaces.name,
                lat: savedPlaces.lat,
                lng: savedPlaces.lng,
                radiusMeters: savedPlaces.radiusMeters,
                notifyEnter: savedPlaces.notifyEnter,
                notifyExit: savedPlaces.notifyExit,
                color: savedPlaces.color,
                createdAt: savedPlaces.createdAt,
              })
              .from(savedPlaces)
              .orderBy(asc(savedPlaces.createdAt), asc(savedPlaces.id))
          : [];

        if (row.pendingWaypointsSync || row.pendingLocationRequest) {
          await tx
            .update(users)
            .set({
              pendingWaypointsSync: false,
              pendingLocationRequest: false,
            })
            .where(eq(users.id, userId));
        }

        return {
          pendingWaypointsSync: row.pendingWaypointsSync,
          pendingLocationRequest: row.pendingLocationRequest,
          savedPlaces: places,
        };
      });
    },
  };
}

interface PendingGeofenceAlert {
  place: SavedPlaceRecord;
  event: 'enter' | 'leave';
}

/**
 * OwnTracks GPS ingestion, native waypoint command sync, hysteresis geofencing,
 * saved places management, and `.otrc` provisioning service.
 */
export function createLocationService(
  repo: LocationRepository,
  options: LocationServiceOptions,
): LocationService {
  const { env, realtimeHub, pushService } = options;
  const clock = options.now ?? (() => new Date());
  const logger: LocationLogger | undefined =
    options.logger ??
    (env.NODE_ENV === 'test'
      ? undefined
      : {
          warn: (message, meta) => console.warn(message, meta),
        });

  const tokenDigests: Record<CoupleUsername, Buffer | null> = {
    thiago: env.OWNTRACKS_TOKEN_THIAGO
      ? Buffer.from(hashToken(env.OWNTRACKS_TOKEN_THIAGO), 'hex')
      : null,
    nathaly: env.OWNTRACKS_TOKEN_NATHALY
      ? Buffer.from(hashToken(env.OWNTRACKS_TOKEN_NATHALY), 'hex')
      : null,
  };

  async function buildOverviewAndBroadcast(
    updatedUserId: string,
  ): Promise<void> {
    if (!realtimeHub) {
      return;
    }
    const [coupleUsers, states, places] = await Promise.all([
      repo.listCoupleUsers(),
      repo.listLocationStates(),
      repo.listSavedPlaces(),
    ]);
    const stateByUser = new Map(states.map((s) => [s.userId, s]));
    const activePlaceNamesById = new Map(places.map((p) => [p.id, p.name]));
    const partners = coupleUsers.map((user) =>
      toPartnerLocationDto(user, stateByUser.get(user.id), activePlaceNamesById),
    );
    const updatedPartner = partners.find((p) => p.userId === updatedUserId);
    if (!updatedPartner) {
      return;
    }

    realtimeHub.broadcast({
      type: 'location_update',
      partner: updatedPartner,
      distanceMeters: computeDistanceMeters(partners),
    });
  }

  async function dispatchGeofenceAlerts(
    user: LocationUserRecord,
    alerts: PendingGeofenceAlert[],
  ): Promise<void> {
    if (!pushService || alerts.length === 0) {
      return;
    }

    const coupleUsers = await repo.listCoupleUsers();
    const partner = coupleUsers.find((candidate) => candidate.id !== user.id);
    if (!partner) {
      return;
    }

    for (const alert of alerts) {
      const title =
        alert.event === 'enter'
          ? `${user.displayName} chegou em ${alert.place.name}`
          : `${user.displayName} saiu de ${alert.place.name}`;
      const body =
        alert.event === 'enter'
          ? `${user.displayName} acabou de chegar em ${alert.place.name}.`
          : `${user.displayName} acabou de sair de ${alert.place.name}.`;

      try {
        await pushService.notifyPartner({
          senderId: user.id,
          recipientId: partner.id,
          title,
          body,
          category:
            alert.event === 'enter' ? 'geofence_enter' : 'geofence_exit',
          deepLink: LOCATION_DEEP_LINK,
        });
      } catch (err: unknown) {
        logger?.warn('Geofence push notification failed', {
          user: user.username,
          placeId: alert.place.id,
          event: alert.event,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  async function buildRemoteCommands(
    userId: string,
  ): Promise<OwnTracksRemoteCommand[]> {
    const drained = await repo.drainPendingCommands(userId);
    const commands: OwnTracksRemoteCommand[] = [];

    if (drained.pendingWaypointsSync) {
      commands.push({
        _type: 'cmd',
        action: 'setWaypoints',
        waypoints: {
          _type: 'waypoints',
          waypoints: drained.savedPlaces.map(toOwnTracksWaypoint),
        },
      });
    }

    if (drained.pendingLocationRequest) {
      commands.push({
        _type: 'cmd',
        action: 'reportLocation',
      });
    }

    return commands;
  }

  return {
    authenticateOwntracksToken(
      rawToken: string,
      expectedUsername?: CoupleUsername,
    ): CoupleUsername | null {
      if (rawToken.length === 0) {
        return null;
      }
      const candidateDigest = Buffer.from(hashToken(rawToken), 'hex');
      const thiagoMatched = digestMatches(candidateDigest, tokenDigests.thiago);
      const nathalyMatched = digestMatches(
        candidateDigest,
        tokenDigests.nathaly,
      );

      if (expectedUsername === 'thiago') {
        return thiagoMatched ? 'thiago' : null;
      }
      if (expectedUsername === 'nathaly') {
        return nathalyMatched ? 'nathaly' : null;
      }
      if (thiagoMatched) {
        return 'thiago';
      }
      if (nathalyMatched) {
        return 'nathaly';
      }
      return null;
    },

    async ingestOwntracksPayload(
      username: CoupleUsername,
      payload: unknown,
      now: Date = clock(),
    ): Promise<OwnTracksRemoteCommand[]> {
      const user = await repo.findUserByUsername(username);
      if (!user) {
        throw new LocationNotFoundError('Usuário não encontrado');
      }

      if (!isPlainRecord(payload) || typeof payload._type !== 'string') {
        return buildRemoteCommands(user.id);
      }

      const payloadType = payload._type;
      if (payloadType !== 'location' && payloadType !== 'transition') {
        return buildRemoteCommands(user.id);
      }

      const nowMs = now.getTime();
      const cutoff = new Date(nowMs - LOCATION_HISTORY_RETENTION_MS);

      const { alerts, shouldBroadcast } =
        payloadType === 'location'
          ? await (() => {
              const parsed = owntracksLocationSchema.safeParse(payload);
              if (!parsed.success) {
                throw new LocationValidationError(
                  parsed.error.issues[0]?.message ??
                    'Payload de localização inválido',
                );
              }
              const data = parsed.data;
              const battery = normalizeBattery(data.batt);
              const accuracy = data.acc ?? null;
              const recordedAt =
                data.tst !== undefined
                  ? new Date(data.tst * 1000)
                  : new Date(nowMs);

              return repo.applyLocationUpdate(user.id, ({ state, places }) => {
                const baseState = state ?? defaultState(user.id, now);
                const isHistorical =
                  baseState.recordedAt !== null &&
                  recordedAt.getTime() < baseState.recordedAt.getTime();
                if (isHistorical) {
                  return {
                    historyEntry: {
                      userId: user.id,
                      lat: data.lat,
                      lng: data.lon,
                      accuracy,
                      battery,
                      recordedAt,
                    },
                    pruneHistoryBefore: cutoff,
                    output: {
                      alerts: [] as PendingGeofenceAlert[],
                      shouldBroadcast: false,
                    },
                  };
                }

                const insideSet = new Set(baseState.insidePlaceIdsJson);
                const lastTransitions: Record<string, LocationTransitionEntry> =
                  { ...baseState.lastTransitionJson };
                const pendingAlerts: PendingGeofenceAlert[] = [];

                if (
                  data.acc === undefined ||
                  data.acc <= GEOFENCE_MAX_ACCURACY_METERS
                ) {
                  for (const place of places) {
                    const distance = haversineMeters(
                      data.lat,
                      data.lon,
                      place.lat,
                      place.lng,
                    );
                    const isInside = insideSet.has(place.id);
                    const inCooldown = isInCooldown(
                      lastTransitions[place.id],
                      nowMs,
                    );

                    if (
                      !isInside &&
                      distance <= place.radiusMeters &&
                      !inCooldown
                    ) {
                      insideSet.add(place.id);
                      lastTransitions[place.id] = {
                        event: 'enter',
                        at: now.toISOString(),
                      };
                      if (place.notifyEnter && !baseState.sharingPaused) {
                        pendingAlerts.push({ place, event: 'enter' });
                      }
                    } else if (
                      isInside &&
                      distance >
                        place.radiusMeters + GEOFENCE_EXIT_HYSTERESIS_METERS &&
                      !inCooldown
                    ) {
                      insideSet.delete(place.id);
                      lastTransitions[place.id] = {
                        event: 'leave',
                        at: now.toISOString(),
                      };
                      if (place.notifyExit && !baseState.sharingPaused) {
                        pendingAlerts.push({ place, event: 'leave' });
                      }
                    }
                  }
                }

                return {
                  historyEntry: {
                    userId: user.id,
                    lat: data.lat,
                    lng: data.lon,
                    accuracy,
                    battery,
                    recordedAt,
                  },
                  pruneHistoryBefore: cutoff,
                  stateUpdate: {
                    lat: data.lat,
                    lng: data.lon,
                    accuracy,
                    battery,
                    recordedAt,
                    insidePlaceIdsJson: [...insideSet],
                    lastTransitionJson: lastTransitions,
                    updatedAt: now,
                  },
                  output: {
                    alerts: pendingAlerts,
                    shouldBroadcast: !baseState.sharingPaused,
                  },
                };
              });
            })()
          : await (() => {
              const parsed = owntracksTransitionSchema.safeParse(payload);
              if (!parsed.success) {
                throw new LocationValidationError(
                  parsed.error.issues[0]?.message ??
                    'Payload de transição inválido',
                );
              }
              const data = parsed.data;
              const recordedAt =
                data.tst !== undefined
                  ? new Date(data.tst * 1000)
                  : new Date(nowMs);
              const accurateEnough =
                data.acc === undefined ||
                data.acc <= GEOFENCE_MAX_ACCURACY_METERS;

              return repo.applyLocationUpdate(user.id, ({ state, places }) => {
                const baseState = state ?? defaultState(user.id, now);
                const isHistorical =
                  baseState.recordedAt !== null &&
                  recordedAt.getTime() < baseState.recordedAt.getTime();
                if (isHistorical) {
                  const historyEntry: LocationHistoryInsert | undefined =
                    data.lat !== undefined && data.lon !== undefined
                      ? {
                          userId: user.id,
                          lat: data.lat,
                          lng: data.lon,
                          accuracy: data.acc ?? null,
                          battery: baseState.battery,
                          recordedAt,
                        }
                      : undefined;
                  return {
                    historyEntry,
                    pruneHistoryBefore: cutoff,
                    output: {
                      alerts: [] as PendingGeofenceAlert[],
                      shouldBroadcast: false,
                    },
                  };
                }

                const insideSet = new Set(baseState.insidePlaceIdsJson);
                const lastTransitions: Record<string, LocationTransitionEntry> =
                  { ...baseState.lastTransitionJson };
                const pendingAlerts: PendingGeofenceAlert[] = [];
                let lat = baseState.lat;
                let lng = baseState.lng;
                let accuracy = baseState.accuracy;
                let nextRecordedAt = baseState.recordedAt;
                let historyEntry: LocationHistoryInsert | undefined;
                let shouldPersistState = false;
                let broadcast = false;

                if (data.lat !== undefined && data.lon !== undefined) {
                  accuracy = data.acc ?? null;
                  lat = data.lat;
                  lng = data.lon;
                  nextRecordedAt = recordedAt;
                  historyEntry = {
                    userId: user.id,
                    lat: data.lat,
                    lng: data.lon,
                    accuracy,
                    battery: baseState.battery,
                    recordedAt,
                  };
                  shouldPersistState = true;
                  broadcast = !baseState.sharingPaused;
                }

                const matchedPlace = accurateEnough
                  ? matchTransitionPlace(places, data.rid, data.desc)
                  : null;
                if (matchedPlace) {
                  const isInside = insideSet.has(matchedPlace.id);
                  const inCooldown = isInCooldown(
                    lastTransitions[matchedPlace.id],
                    nowMs,
                  );

                  if (data.event === 'enter' && !isInside && !inCooldown) {
                    insideSet.add(matchedPlace.id);
                    lastTransitions[matchedPlace.id] = {
                      event: 'enter',
                      at: now.toISOString(),
                    };
                    shouldPersistState = true;
                    broadcast = !baseState.sharingPaused;
                    if (matchedPlace.notifyEnter && !baseState.sharingPaused) {
                      pendingAlerts.push({
                        place: matchedPlace,
                        event: 'enter',
                      });
                    }
                  } else if (
                    data.event === 'leave' &&
                    isInside &&
                    !inCooldown
                  ) {
                    insideSet.delete(matchedPlace.id);
                    lastTransitions[matchedPlace.id] = {
                      event: 'leave',
                      at: now.toISOString(),
                    };
                    shouldPersistState = true;
                    broadcast = !baseState.sharingPaused;
                    if (matchedPlace.notifyExit && !baseState.sharingPaused) {
                      pendingAlerts.push({
                        place: matchedPlace,
                        event: 'leave',
                      });
                    }
                  }
                }

                return {
                  historyEntry,
                  pruneHistoryBefore: cutoff,
                  stateUpdate: shouldPersistState
                    ? {
                        lat,
                        lng,
                        accuracy,
                        battery: baseState.battery,
                        recordedAt: nextRecordedAt,
                        insidePlaceIdsJson: [...insideSet],
                        lastTransitionJson: lastTransitions,
                        updatedAt: now,
                      }
                    : undefined,
                  output: {
                    alerts: pendingAlerts,
                    shouldBroadcast: broadcast,
                  },
                };
              });
            })();

      if (shouldBroadcast) {
        await buildOverviewAndBroadcast(user.id);
      }

      await dispatchGeofenceAlerts(user, alerts);

      return buildRemoteCommands(user.id);
    },

    async getOverview(): Promise<LocationOverviewDto> {
      const [coupleUsers, states, places] = await Promise.all([
        repo.listCoupleUsers(),
        repo.listLocationStates(),
        repo.listSavedPlaces(),
      ]);
      const stateByUser = new Map(states.map((s) => [s.userId, s]));
      const activePlaceNamesById = new Map(places.map((p) => [p.id, p.name]));
      const partners = coupleUsers.map((user) =>
        toPartnerLocationDto(
          user,
          stateByUser.get(user.id),
          activePlaceNamesById,
        ),
      );

      return {
        partners,
        distanceMeters: computeDistanceMeters(partners),
        savedPlaces: places.map(toSavedPlaceDto),
        maxSavedPlaces: MAX_SAVED_PLACES,
      };
    },

    async createSavedPlace(
      input: CreateSavedPlaceInput,
    ): Promise<SavedPlaceDto> {
      const created = await repo.createSavedPlace(input, MAX_SAVED_PLACES);
      return toSavedPlaceDto(created);
    },

    async updateSavedPlace(
      id: string,
      input: UpdateSavedPlaceInput,
    ): Promise<SavedPlaceDto | null> {
      const updated = await repo.updateSavedPlace(id, input);
      return updated ? toSavedPlaceDto(updated) : null;
    },

    async deleteSavedPlace(id: string): Promise<boolean> {
      return repo.deleteSavedPlace(id);
    },

    async requestPartnerRefresh(
      requesterUsername: CoupleUsername,
    ): Promise<void> {
      const targetUsername: CoupleUsername =
        requesterUsername === 'thiago' ? 'nathaly' : 'thiago';
      const updated = await repo.setPendingLocationRequest(targetUsername);
      if (!updated) {
        throw new LocationNotFoundError('Parceiro não encontrado');
      }
    },

    async setSharingPaused(
      username: CoupleUsername,
      paused: boolean,
    ): Promise<void> {
      const user = await repo.findUserByUsername(username);
      if (!user) {
        throw new LocationNotFoundError('Usuário não encontrado');
      }

      await repo.updateSharingPaused(user.id, paused, clock());
      await buildOverviewAndBroadcast(user.id);
    },

    buildOtrcConfig(username: CoupleUsername): Record<string, unknown> {
      const token =
        username === 'thiago'
          ? env.OWNTRACKS_TOKEN_THIAGO
          : env.OWNTRACKS_TOKEN_NATHALY;
      if (!token) {
        throw new LocationConfigError(
          `Token OwnTracks não configurado para ${username}`,
        );
      }
      return {
        _type: 'configuration',
        mode: 3,
        monitoring: 1,
        cmd: true,
        auth: true,
        url: OWNTRACKS_INGEST_URL,
        username,
        password: token,
      };
    },
  };
}
