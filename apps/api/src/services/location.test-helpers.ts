import { randomUUID } from 'node:crypto';
import type {
  CoupleUsername,
  CreateSavedPlaceInput,
  UpdateSavedPlaceInput,
} from '@nos/shared';
import type { LocationTransitionEntry } from '../db/schema.js';
import {
  LocationValidationError,
  type DrainedPendingCommands,
  type LocationHistoryInsert,
  type LocationRepository,
  type LocationStateRecord,
  type LocationUpdateContext,
  type LocationUpdateResult,
  type LocationUserRecord,
  type PendingCommandFlags,
  type SavedPlaceRecord,
} from './location.service.js';
import { isUuid } from './media.service.js';

export interface InMemoryLocationUser {
  id: string;
  username: CoupleUsername;
  displayName: string;
}

export interface InMemoryLocationRepositoryOptions {
  getUsers: () => ReadonlyArray<InMemoryLocationUser>;
  now?: () => Date;
}

export interface StoredLocationHistoryEntry extends LocationHistoryInsert {
  id: string;
}

export interface InMemoryLocationRepository extends LocationRepository {
  getHistory(): StoredLocationHistoryEntry[];
  seedHistoryEntry(entry: LocationHistoryInsert): void;
  getPendingFlags(username: CoupleUsername): PendingCommandFlags;
}

function coupleSortIndex(username: CoupleUsername): number {
  return username === 'thiago' ? 0 : 1;
}

function cloneState(state: LocationStateRecord): LocationStateRecord {
  const transitions: Record<string, LocationTransitionEntry> = {};
  for (const [key, value] of Object.entries(state.lastTransitionJson)) {
    transitions[key] = { ...value };
  }
  return {
    ...state,
    recordedAt: state.recordedAt ? new Date(state.recordedAt.getTime()) : null,
    updatedAt: new Date(state.updatedAt.getTime()),
    insidePlaceIdsJson: [...state.insidePlaceIdsJson],
    lastTransitionJson: transitions,
  };
}

function clonePlace(place: SavedPlaceRecord): SavedPlaceRecord {
  return {
    ...place,
    createdAt: new Date(place.createdAt.getTime()),
  };
}

/**
 * Deterministic in-memory LocationRepository for unit, route, and CLI tests.
 * Zero test-framework imports so sibling tasks can reuse it directly.
 */
export function createInMemoryLocationRepository(
  opts: InMemoryLocationRepositoryOptions,
): InMemoryLocationRepository {
  const now = opts.now ?? (() => new Date());
  const statesByUserId = new Map<string, LocationStateRecord>();
  const placesById = new Map<string, SavedPlaceRecord>();
  const history: StoredLocationHistoryEntry[] = [];
  const pendingByUsername = new Map<CoupleUsername, PendingCommandFlags>();
  const userLocks = new Map<string, Promise<void>>();

  async function withUserLock<T>(
    userId: string,
    fn: () => T | Promise<T>,
  ): Promise<T> {
    const previous = userLocks.get(userId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => current);
    userLocks.set(userId, tail);
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (userLocks.get(userId) === tail) {
        userLocks.delete(userId);
      }
    }
  }

  function listSortedPlacesSync(): SavedPlaceRecord[] {
    return [...placesById.values()]
      .sort((a, b) => {
        const diff = a.createdAt.getTime() - b.createdAt.getTime();
        return diff !== 0 ? diff : a.id.localeCompare(b.id);
      })
      .map(clonePlace);
  }

  function getFlags(username: CoupleUsername): PendingCommandFlags {
    let flags = pendingByUsername.get(username);
    if (!flags) {
      flags = { pendingWaypointsSync: false, pendingLocationRequest: false };
      pendingByUsername.set(username, flags);
    }
    return flags;
  }

  function markAllPendingWaypoints(): void {
    for (const user of opts.getUsers()) {
      getFlags(user.username).pendingWaypointsSync = true;
    }
  }

  return {
    async listCoupleUsers(): Promise<LocationUserRecord[]> {
      return [...opts.getUsers()]
        .map((u) => ({
          id: u.id,
          username: u.username,
          displayName: u.displayName,
        }))
        .sort(
          (a, b) => coupleSortIndex(a.username) - coupleSortIndex(b.username),
        );
    },

    async findUserByUsername(
      username: CoupleUsername,
    ): Promise<LocationUserRecord | null> {
      const user = opts.getUsers().find((u) => u.username === username);
      return user
        ? { id: user.id, username: user.username, displayName: user.displayName }
        : null;
    },

    async listLocationStates(): Promise<LocationStateRecord[]> {
      return [...statesByUserId.values()].map(cloneState);
    },

    async applyLocationUpdate<T>(
      userId: string,
      mutate: (ctx: LocationUpdateContext) => LocationUpdateResult<T>,
    ): Promise<T> {
      return withUserLock(userId, () => {
        const existing = statesByUserId.get(userId);
        const result = mutate({
          state: existing ? cloneState(existing) : null,
          places: listSortedPlacesSync(),
        });

        if (result.historyEntry) {
          history.push({
            id: randomUUID(),
            userId: result.historyEntry.userId,
            lat: result.historyEntry.lat,
            lng: result.historyEntry.lng,
            accuracy: result.historyEntry.accuracy,
            battery: result.historyEntry.battery,
            recordedAt: new Date(result.historyEntry.recordedAt.getTime()),
          });
        }

        if (result.pruneHistoryBefore) {
          const cutoffMs = result.pruneHistoryBefore.getTime();
          for (let i = history.length - 1; i >= 0; i -= 1) {
            if (
              history[i]!.userId === userId &&
              history[i]!.recordedAt.getTime() < cutoffMs
            ) {
              history.splice(i, 1);
            }
          }
        }

        if (result.stateUpdate) {
          const update = result.stateUpdate;
          const current = statesByUserId.get(userId);
          // Mirror PG onConflictDoUpdate: never overwrite sharingPaused during ingestion.
          statesByUserId.set(
            userId,
            cloneState({
              userId,
              lat: update.lat,
              lng: update.lng,
              accuracy: update.accuracy,
              battery: update.battery,
              recordedAt: update.recordedAt,
              sharingPaused: current?.sharingPaused ?? false,
              insidePlaceIdsJson: update.insidePlaceIdsJson,
              lastTransitionJson: update.lastTransitionJson,
              updatedAt: update.updatedAt,
            }),
          );
        }

        return result.output;
      });
    },

    async updateSharingPaused(
      userId: string,
      paused: boolean,
      updatedAt: Date,
    ): Promise<LocationStateRecord> {
      return withUserLock(userId, () => {
        const current = statesByUserId.get(userId);
        const next: LocationStateRecord = current
          ? {
              ...cloneState(current),
              sharingPaused: paused,
              updatedAt: new Date(updatedAt.getTime()),
            }
          : {
              userId,
              lat: null,
              lng: null,
              accuracy: null,
              battery: null,
              recordedAt: null,
              sharingPaused: paused,
              insidePlaceIdsJson: [],
              lastTransitionJson: {},
              updatedAt: new Date(updatedAt.getTime()),
            };
        statesByUserId.set(userId, cloneState(next));
        return cloneState(next);
      });
    },

    async listSavedPlaces(): Promise<SavedPlaceRecord[]> {
      return listSortedPlacesSync();
    },

    async findSavedPlaceById(id: string): Promise<SavedPlaceRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const found = placesById.get(id.toLowerCase());
      return found ? clonePlace(found) : null;
    },

    async createSavedPlace(
      input: CreateSavedPlaceInput,
      maxPlaces: number,
    ): Promise<SavedPlaceRecord> {
      if (placesById.size >= maxPlaces) {
        throw new LocationValidationError(
          `Limite máximo de ${maxPlaces} locais salvos atingido`,
        );
      }

      const record: SavedPlaceRecord = {
        id: randomUUID(),
        name: input.name,
        lat: input.lat,
        lng: input.lng,
        radiusMeters: input.radiusMeters,
        notifyEnter: input.notifyEnter,
        notifyExit: input.notifyExit,
        color: input.color,
        createdAt: new Date(now().getTime()),
      };
      placesById.set(record.id.toLowerCase(), record);
      markAllPendingWaypoints();
      return clonePlace(record);
    },

    async updateSavedPlace(
      id: string,
      input: UpdateSavedPlaceInput,
    ): Promise<SavedPlaceRecord | null> {
      if (!isUuid(id)) {
        return null;
      }
      const existing = placesById.get(id.toLowerCase());
      if (!existing) {
        return null;
      }

      let modified = false;
      if (input.name !== undefined) {
        existing.name = input.name;
        modified = true;
      }
      if (input.lat !== undefined) {
        existing.lat = input.lat;
        modified = true;
      }
      if (input.lng !== undefined) {
        existing.lng = input.lng;
        modified = true;
      }
      if (input.radiusMeters !== undefined) {
        existing.radiusMeters = input.radiusMeters;
        modified = true;
      }
      if (input.notifyEnter !== undefined) {
        existing.notifyEnter = input.notifyEnter;
        modified = true;
      }
      if (input.notifyExit !== undefined) {
        existing.notifyExit = input.notifyExit;
        modified = true;
      }
      if (input.color !== undefined) {
        existing.color = input.color;
        modified = true;
      }

      if (modified) {
        markAllPendingWaypoints();
      }
      return clonePlace(existing);
    },

    async deleteSavedPlace(id: string): Promise<boolean> {
      if (!isUuid(id)) {
        return false;
      }
      const targetLower = id.toLowerCase();
      const deleted = placesById.delete(targetLower);
      if (!deleted) {
        return false;
      }

      markAllPendingWaypoints();

      for (const state of statesByUserId.values()) {
        state.insidePlaceIdsJson = state.insidePlaceIdsJson.filter(
          (placeId) => placeId.toLowerCase() !== targetLower,
        );
        for (const key of Object.keys(state.lastTransitionJson)) {
          if (key.toLowerCase() === targetLower) {
            delete state.lastTransitionJson[key];
          }
        }
      }

      return true;
    },

    async setPendingLocationRequest(username: CoupleUsername): Promise<boolean> {
      const user = opts.getUsers().find((u) => u.username === username);
      if (!user) {
        return false;
      }
      getFlags(username).pendingLocationRequest = true;
      return true;
    },

    async drainPendingCommands(
      userId: string,
    ): Promise<DrainedPendingCommands> {
      const user = opts.getUsers().find((u) => u.id === userId);
      if (!user) {
        return {
          pendingWaypointsSync: false,
          pendingLocationRequest: false,
          savedPlaces: [],
        };
      }
      const flags = getFlags(user.username);
      const pendingWaypointsSync = flags.pendingWaypointsSync;
      const pendingLocationRequest = flags.pendingLocationRequest;
      const savedPlaces = pendingWaypointsSync ? listSortedPlacesSync() : [];
      flags.pendingWaypointsSync = false;
      flags.pendingLocationRequest = false;
      return {
        pendingWaypointsSync,
        pendingLocationRequest,
        savedPlaces,
      };
    },

    getHistory(): StoredLocationHistoryEntry[] {
      return history.map((entry) => ({
        ...entry,
        recordedAt: new Date(entry.recordedAt.getTime()),
      }));
    },

    seedHistoryEntry(entry: LocationHistoryInsert): void {
      history.push({
        id: randomUUID(),
        userId: entry.userId,
        lat: entry.lat,
        lng: entry.lng,
        accuracy: entry.accuracy,
        battery: entry.battery,
        recordedAt: new Date(entry.recordedAt.getTime()),
      });
    },

    getPendingFlags(username: CoupleUsername): PendingCommandFlags {
      return { ...getFlags(username) };
    },
  };
}
