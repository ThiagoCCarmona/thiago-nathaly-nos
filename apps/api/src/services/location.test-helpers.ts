import { randomUUID } from 'node:crypto';
import type {
  CoupleUsername,
  CreateSavedPlaceInput,
  UpdateSavedPlaceInput,
} from '@nos/shared';
import type { LocationTransitionEntry } from '../db/schema.js';
import {
  LocationValidationError,
  type LocationHistoryInsert,
  type LocationRepository,
  type LocationStateRecord,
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

    async findLocationState(
      userId: string,
    ): Promise<LocationStateRecord | null> {
      if (!isUuid(userId)) {
        return null;
      }
      const existing = statesByUserId.get(userId);
      return existing ? cloneState(existing) : null;
    },

    async upsertLocationState(
      state: LocationStateRecord,
    ): Promise<LocationStateRecord> {
      const stored = cloneState(state);
      statesByUserId.set(state.userId, stored);
      return cloneState(stored);
    },

    async insertHistoryEntry(entry: LocationHistoryInsert): Promise<void> {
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

    async pruneHistoryBefore(cutoff: Date): Promise<number> {
      const cutoffMs = cutoff.getTime();
      let removed = 0;
      for (let i = history.length - 1; i >= 0; i -= 1) {
        if (history[i]!.recordedAt.getTime() < cutoffMs) {
          history.splice(i, 1);
          removed += 1;
        }
      }
      return removed;
    },

    async listSavedPlaces(): Promise<SavedPlaceRecord[]> {
      return [...placesById.values()]
        .sort((a, b) => {
          const diff = a.createdAt.getTime() - b.createdAt.getTime();
          return diff !== 0 ? diff : a.id.localeCompare(b.id);
        })
        .map(clonePlace);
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

    async drainPendingCommands(userId: string): Promise<PendingCommandFlags> {
      const user = opts.getUsers().find((u) => u.id === userId);
      if (!user) {
        return { pendingWaypointsSync: false, pendingLocationRequest: false };
      }
      const flags = getFlags(user.username);
      const snapshot: PendingCommandFlags = {
        pendingWaypointsSync: flags.pendingWaypointsSync,
        pendingLocationRequest: flags.pendingLocationRequest,
      };
      flags.pendingWaypointsSync = false;
      flags.pendingLocationRequest = false;
      return snapshot;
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
