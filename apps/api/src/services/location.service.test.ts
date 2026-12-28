import { randomUUID } from 'node:crypto';
import {
  DEFAULT_QUICK_NOTIFICATIONS,
  MAX_SAVED_PLACES,
  haversineMeters,
} from '@nos/shared';
import { describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../config/env.js';
import { createAuthService } from './auth.service.js';
import { createInMemoryAuthRepository } from './auth.test-helpers.js';
import {
  LocationConfigError,
  LocationValidationError,
  createLocationService,
} from './location.service.js';
import { createInMemoryLocationRepository } from './location.test-helpers.js';
import { createPushService, type PushService } from './push.service.js';
import { createInMemoryPushRepository } from './push.test-helpers.js';
import { createRealtimeHub, type WsLike } from './realtime.hub.js';

const CASA_LAT = -23.5505;
const CASA_LNG = -46.6333;

/**
 * Returns a latitude shifted north from `baseLat` by approximately `meters`.
 * Uses 1 degree latitude = 111,194.9266 m (Earth mean radius 6,371,000 m).
 */
function shiftNorth(baseLat: number, meters: number): number {
  const deg = meters / 111_194.92664455873;
  return baseLat + deg;
}

function createFakeSocket() {
  const sent: string[] = [];
  const socket: WsLike = {
    readyState: 1,
    send(data: string) {
      sent.push(data);
    },
  };
  return {
    socket,
    events: () => sent.map((raw) => JSON.parse(raw) as Record<string, unknown>),
    clear: () => {
      sent.length = 0;
    },
  };
}

async function setupLocationFixture(options: {
  thiagoToken?: string;
  nathalyToken?: string;
  startTime?: Date;
  pushService?: Pick<PushService, 'notifyPartner'>;
} = {}) {
  let currentTime = new Date(
    (options.startTime ?? new Date('2026-12-28T12:00:00.000Z')).getTime(),
  );
  const now = () => new Date(currentTime.getTime());
  const advanceMs = (ms: number) => {
    currentTime = new Date(currentTime.getTime() + ms);
  };

  const env = loadEnv({
    NODE_ENV: 'test',
    OWNTRACKS_TOKEN_THIAGO: options.thiagoToken ?? 'thiago-secret-token-123',
    OWNTRACKS_TOKEN_NATHALY:
      options.nathalyToken ?? 'nathaly-secret-token-456',
  });

  const authRepo = createInMemoryAuthRepository();
  const authService = createAuthService(authRepo);
  await authService.seedCoupleUsers({
    thiago: 'thiago-strong-password',
    nathaly: 'nathaly-strong-password',
  });

  const users = authRepo.getUsers();
  const thiagoUser = users.find((u) => u.username === 'thiago')!;
  const nathalyUser = users.find((u) => u.username === 'nathaly')!;

  const realtimeHub = createRealtimeHub();
  const thiagoSocket = createFakeSocket();
  const nathalySocket = createFakeSocket();
  realtimeHub.registerConnection(
    {
      id: thiagoUser.id,
      username: thiagoUser.username,
      displayName: thiagoUser.displayName,
    },
    thiagoSocket.socket,
  );
  realtimeHub.registerConnection(
    {
      id: nathalyUser.id,
      username: nathalyUser.username,
      displayName: nathalyUser.displayName,
    },
    nathalySocket.socket,
  );

  const pushRepo = createInMemoryPushRepository({
    getUsers: () => authRepo.getUsers(),
    now,
  });
  const realPushService = createPushService(pushRepo, { env, realtimeHub });
  await realPushService.seedDefaultPresets();
  void DEFAULT_QUICK_NOTIFICATIONS;

  const notifySpy = vi.spyOn(realPushService, 'notifyPartner');
  const locationRepo = createInMemoryLocationRepository({
    getUsers: () => authRepo.getUsers(),
    now,
  });

  const locationService = createLocationService(locationRepo, {
    env,
    realtimeHub,
    pushService: options.pushService ?? realPushService,
    now,
  });

  return {
    env,
    thiagoUser,
    nathalyUser,
    realtimeHub,
    thiagoSocket,
    nathalySocket,
    pushRepo,
    realPushService,
    notifySpy,
    locationRepo,
    locationService,
    now,
    advanceMs,
  };
}

describe('LocationService', () => {
  it('authenticates OwnTracks tokens in constant time and enforces optional expectedUsername', async () => {
    const { locationService } = await setupLocationFixture({
      thiagoToken: 'tok-thiago-abc',
      nathalyToken: 'tok-nathaly-xyz',
    });

    expect(locationService.authenticateOwntracksToken('tok-thiago-abc')).toBe(
      'thiago',
    );
    expect(locationService.authenticateOwntracksToken('tok-nathaly-xyz')).toBe(
      'nathaly',
    );
    expect(locationService.authenticateOwntracksToken('wrong-token')).toBeNull();
    expect(locationService.authenticateOwntracksToken('')).toBeNull();
    expect(
      locationService.authenticateOwntracksToken('tok-thiago-abc', 'nathaly'),
    ).toBeNull();
    expect(
      locationService.authenticateOwntracksToken('tok-nathaly-xyz', 'thiago'),
    ).toBeNull();
    expect(
      locationService.authenticateOwntracksToken('tok-nathaly-xyz', 'nathaly'),
    ).toBe('nathaly');

    // Unconfigured tokens must never match anything.
    const unconfiguredEnv = loadEnv({ NODE_ENV: 'test' });
    const emptyRepo = createInMemoryLocationRepository({ getUsers: () => [] });
    const unconfiguredService = createLocationService(emptyRepo, {
      env: unconfiguredEnv,
    });
    expect(unconfiguredService.authenticateOwntracksToken('')).toBeNull();
    expect(
      unconfiguredService.authenticateOwntracksToken('tok-thiago-abc'),
    ).toBeNull();
    expect(() => unconfiguredService.buildOtrcConfig('thiago')).toThrow(
      LocationConfigError,
    );
  });

  it('normalizes OwnTracks battery values (-1 -> null, floats -> rounded 0..100)', async () => {
    const { locationService, locationRepo, now } = await setupLocationFixture();

    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'location',
        lat: CASA_LAT,
        lon: CASA_LNG,
        acc: 12,
        batt: -1,
      },
      now(),
    );
    let overview = await locationService.getOverview();
    expect(
      overview.partners.find((p) => p.username === 'nathaly')?.battery,
    ).toBeNull();

    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'location',
        lat: CASA_LAT,
        lon: CASA_LNG,
        acc: 12,
        batt: 73.6,
      },
      now(),
    );
    overview = await locationService.getOverview();
    expect(
      overview.partners.find((p) => p.username === 'nathaly')?.battery,
    ).toBe(74);

    const history = locationRepo.getHistory();
    expect(history[0]?.battery).toBeNull();
    expect(history[1]?.battery).toBe(74);
  });

  it('enforces accuracy <= 100m guard, +35m exit hysteresis, and 3-minute per-place cooldown', async () => {
    const { locationService, notifySpy, now, advanceMs } =
      await setupLocationFixture();

    const casa = await locationService.createSavedPlace({
      name: 'Casa',
      lat: CASA_LAT,
      lng: CASA_LNG,
      radiusMeters: 150,
      notifyEnter: true,
      notifyExit: true,
      color: 'pink',
    });

    // Clear waypoints sync flag from creation before testing geofence pings.
    await locationService.ingestOwntracksPayload('nathaly', { _type: 'lwt' }, now());

    // 1) Inside Casa but acc = 180 (> 100m) -> updates position, fires 0 notifications.
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'location',
        lat: CASA_LAT,
        lon: CASA_LNG,
        acc: 180,
      },
      now(),
    );
    expect(notifySpy).toHaveBeenCalledTimes(0);
    expect(
      (await locationService.getOverview()).partners.find(
        (p) => p.username === 'nathaly',
      )?.lat,
    ).toBeCloseTo(CASA_LAT, 5);

    // 2) Inside Casa with acc = 15 -> fires 1 "chegou em Casa" notification.
    advanceMs(10_000);
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'location',
        lat: CASA_LAT,
        lon: CASA_LNG,
        acc: 15,
      },
      now(),
    );
    expect(notifySpy).toHaveBeenCalledTimes(1);
    expect(notifySpy.mock.calls[0]?.[0]).toMatchObject({
      deepLink: '/app/mapa',
      category: 'geofence_enter',
    });
    expect(notifySpy.mock.calls[0]?.[0].title).toContain('chegou em Casa');

    // 3) At 170m (outside 150m radius, inside 150 + 35 = 185m hysteresis) -> 0 exit notifications.
    const lat170 = shiftNorth(CASA_LAT, 170);
    expect(haversineMeters(CASA_LAT, CASA_LNG, lat170, CASA_LNG)).toBeGreaterThan(165);
    expect(haversineMeters(CASA_LAT, CASA_LNG, lat170, CASA_LNG)).toBeLessThan(185);
    advanceMs(5 * 60_000);
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'location',
        lat: lat170,
        lon: CASA_LNG,
        acc: 10,
      },
      now(),
    );
    expect(notifySpy).toHaveBeenCalledTimes(1);
    expect(
      (await locationService.getOverview()).partners.find(
        (p) => p.username === 'nathaly',
      )?.insidePlaceIds,
    ).toEqual([casa.id]);

    // 4) Re-trigger fresh enter cycle at a second place to test 3-minute cooldown explicitly.
    const trabalho = await locationService.createSavedPlace({
      name: 'Trabalho',
      lat: shiftNorth(CASA_LAT, 2000),
      lng: CASA_LNG,
      radiusMeters: 150,
      notifyEnter: true,
      notifyExit: true,
      color: 'blue',
    });
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'location',
        lat: trabalho.lat,
        lon: trabalho.lng,
        acc: 10,
      },
      now(),
    );
    // Exiting Casa + Entering Trabalho fired (total 3 notifications).
    expect(notifySpy).toHaveBeenCalledTimes(3);
    expect(notifySpy.mock.calls[1]?.[0].title).toContain('saiu de Casa');
    expect(notifySpy.mock.calls[2]?.[0].title).toContain('chegou em Trabalho');

    // 1 minute later at 210m from Trabalho -> suppressed by 3-min cooldown!
    const latWork210 = shiftNorth(trabalho.lat, 210);
    advanceMs(60_000);
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'location',
        lat: latWork210,
        lon: trabalho.lng,
        acc: 10,
      },
      now(),
    );
    expect(notifySpy).toHaveBeenCalledTimes(3);

    // 3 more minutes later (4 min total since enter) still at 210m -> fires 1 "saiu de Trabalho".
    advanceMs(3 * 60_000);
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'location',
        lat: latWork210,
        lon: trabalho.lng,
        acc: 10,
      },
      now(),
    );
    expect(notifySpy).toHaveBeenCalledTimes(4);
    expect(notifySpy.mock.calls[3]?.[0].title).toContain('saiu de Trabalho');
  });

  it('deduplicates native _type: transition (by rid and desc fallback) against subsequent _type: location pings', async () => {
    const { locationService, notifySpy, now, advanceMs } =
      await setupLocationFixture();

    const casa = await locationService.createSavedPlace({
      name: 'Casa',
      lat: CASA_LAT,
      lng: CASA_LNG,
      radiusMeters: 150,
      notifyEnter: true,
      notifyExit: true,
      color: 'pink',
    });

    // Native transition enter matching by rid (case-insensitive).
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'transition',
        event: 'enter',
        rid: casa.id.toUpperCase(),
        lat: CASA_LAT,
        lon: CASA_LNG,
      },
      now(),
    );
    expect(notifySpy).toHaveBeenCalledTimes(1);
    expect(notifySpy.mock.calls[0]?.[0].title).toContain('chegou em Casa');

    // 5 seconds later, coordinate ping inside 150m -> deduplicated (still 1 notification).
    advanceMs(5_000);
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'location',
        lat: CASA_LAT,
        lon: CASA_LNG,
        acc: 10,
      },
      now(),
    );
    expect(notifySpy).toHaveBeenCalledTimes(1);

    // 4 minutes later, native transition leave matching by desc fallback (case-insensitive).
    advanceMs(4 * 60_000);
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'transition',
        event: 'leave',
        desc: '  casa  ',
        lat: shiftNorth(CASA_LAT, 300),
        lon: CASA_LNG,
      },
      now(),
    );
    expect(notifySpy).toHaveBeenCalledTimes(2);
    expect(notifySpy.mock.calls[1]?.[0].title).toContain('saiu de Casa');

    // 5 seconds later, coordinate ping outside radius + 35m -> deduplicated (still 2).
    advanceMs(5_000);
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'location',
        lat: shiftNorth(CASA_LAT, 300),
        lon: CASA_LNG,
        acc: 10,
      },
      now(),
    );
    expect(notifySpy).toHaveBeenCalledTimes(2);
  });

  it('prunes location_history rows older than 7 days on ingestion', async () => {
    const { locationService, locationRepo, nathalyUser, now } =
      await setupLocationFixture();

    const eightDaysAgo = new Date(now().getTime() - 8 * 24 * 60 * 60 * 1000);
    const sixDaysAgo = new Date(now().getTime() - 6 * 24 * 60 * 60 * 1000);
    locationRepo.seedHistoryEntry({
      userId: nathalyUser.id,
      lat: CASA_LAT,
      lng: CASA_LNG,
      accuracy: 10,
      battery: 80,
      recordedAt: eightDaysAgo,
    });
    locationRepo.seedHistoryEntry({
      userId: nathalyUser.id,
      lat: CASA_LAT,
      lng: CASA_LNG,
      accuracy: 10,
      battery: 75,
      recordedAt: sixDaysAgo,
    });

    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'location',
        lat: CASA_LAT,
        lon: CASA_LNG,
        acc: 10,
        batt: 70,
      },
      now(),
    );

    const remaining = locationRepo.getHistory();
    expect(remaining).toHaveLength(2);
    expect(remaining.every((entry) => entry.recordedAt > eightDaysAgo)).toBe(
      true,
    );
  });

  it('enforces 20-place cap, sets pendingWaypointsSync on mutations, cleans state on delete, and drains remote commands atomically', async () => {
    const { locationService, locationRepo, now } = await setupLocationFixture();

    let firstPlaceId = '';
    for (let i = 0; i < MAX_SAVED_PLACES; i += 1) {
      const created = await locationService.createSavedPlace({
        name: `Lugar ${i + 1}`,
        lat: shiftNorth(CASA_LAT, i * 500),
        lng: CASA_LNG,
        radiusMeters: 150,
        notifyEnter: true,
        notifyExit: true,
        color: 'green',
      });
      if (i === 0) {
        firstPlaceId = created.id;
      }
    }

    await expect(
      locationService.createSavedPlace({
        name: 'Lugar 21',
        lat: shiftNorth(CASA_LAT, 25_000),
        lng: CASA_LNG,
        radiusMeters: 150,
        notifyEnter: true,
        notifyExit: true,
        color: 'pink',
      }),
    ).rejects.toThrow(LocationValidationError);

    // Check-in returns setWaypoints with all 20 places formatted per Pre-flight Ruling 3.
    const firstCommands = await locationService.ingestOwntracksPayload(
      'thiago',
      { _type: 'location', lat: CASA_LAT, lon: CASA_LNG, acc: 10 },
      now(),
    );
    expect(firstCommands).toHaveLength(1);
    expect(firstCommands[0]).toMatchObject({
      _type: 'cmd',
      action: 'setWaypoints',
      waypoints: {
        _type: 'waypoints',
      },
    });
    if (firstCommands[0]?._type === 'cmd' && firstCommands[0].action === 'setWaypoints') {
      expect(firstCommands[0].waypoints.waypoints).toHaveLength(MAX_SAVED_PLACES);
      const firstWp = firstCommands[0].waypoints.waypoints.find(
        (wp) => wp.rid === firstPlaceId,
      );
      expect(firstWp).toEqual({
        _type: 'waypoint',
        desc: 'Lugar 1',
        lat: CASA_LAT,
        lon: CASA_LNG,
        rad: 150,
        rid: firstPlaceId,
        tst: Math.floor(now().getTime() / 1000),
      });
    }

    // Immediate next check-in returns [].
    expect(
      await locationService.ingestOwntracksPayload(
        'thiago',
        { _type: 'status' },
        now(),
      ),
    ).toEqual([]);

    // Request partner refresh + delete place 1 -> Thiago should get cleared insidePlaceIds + both commands.
    expect(
      (await locationService.getOverview()).partners.find(
        (p) => p.username === 'thiago',
      )?.insidePlaceIds,
    ).toEqual([firstPlaceId]);

    await locationService.requestPartnerRefresh('nathaly');
    expect(await locationService.deleteSavedPlace(firstPlaceId)).toBe(true);

    expect(
      (await locationService.getOverview()).partners.find(
        (p) => p.username === 'thiago',
      )?.insidePlaceIds,
    ).toEqual([]);
    expect(locationRepo.getPendingFlags('thiago')).toEqual({
      pendingWaypointsSync: true,
      pendingLocationRequest: true,
    });
    expect(locationRepo.getPendingFlags('nathaly')).toEqual({
      pendingWaypointsSync: true,
      pendingLocationRequest: false,
    });

    const combinedCommands = await locationService.ingestOwntracksPayload(
      'thiago',
      { _type: 'cmd' },
      now(),
    );
    expect(combinedCommands.map((c) => c.action)).toEqual([
      'setWaypoints',
      'reportLocation',
    ]);
    expect(
      await locationService.ingestOwntracksPayload(
        'thiago',
        { _type: 'lwt' },
        now(),
      ),
    ).toEqual([]);
  });

  it('suppresses alerts, redacts overview fields, and withholds raw WS coords when sharingPaused is true', async () => {
    const {
      locationService,
      notifySpy,
      thiagoSocket,
      nathalySocket,
      now,
    } = await setupLocationFixture();

    await locationService.createSavedPlace({
      name: 'Casa',
      lat: CASA_LAT,
      lng: CASA_LNG,
      radiusMeters: 150,
      notifyEnter: true,
      notifyExit: true,
      color: 'pink',
    });

    // Establish initial unpaused position for Thiago so distanceMeters can be checked.
    await locationService.ingestOwntracksPayload(
      'thiago',
      { _type: 'location', lat: shiftNorth(CASA_LAT, 500), lon: CASA_LNG, acc: 10 },
      now(),
    );

    await locationService.setSharingPaused('nathaly', true);
    thiagoSocket.clear();
    nathalySocket.clear();

    await locationService.ingestOwntracksPayload(
      'nathaly',
      { _type: 'location', lat: CASA_LAT, lon: CASA_LNG, acc: 10, batt: 85 },
      now(),
    );

    expect(notifySpy).toHaveBeenCalledTimes(0);
    expect(thiagoSocket.events()).toEqual([]);
    expect(nathalySocket.events()).toEqual([]);

    const overview = await locationService.getOverview();
    const nathaly = overview.partners.find((p) => p.username === 'nathaly')!;
    expect(nathaly).toMatchObject({
      sharingPaused: true,
      lat: null,
      lng: null,
      accuracy: null,
      battery: null,
      insidePlaceIds: [],
      insidePlaceNames: [],
    });
    expect(overview.distanceMeters).toBeNull();
  });

  it('catches pushService.notifyPartner errors so ingestion still returns remote commands', async () => {
    const failingPush = {
      notifyPartner: vi.fn(async () => {
        throw new Error('push gateway timeout');
      }),
    };
    const { locationService, now } = await setupLocationFixture({
      pushService: failingPush,
    });

    await locationService.createSavedPlace({
      name: 'Casa',
      lat: CASA_LAT,
      lng: CASA_LNG,
      radiusMeters: 150,
      notifyEnter: true,
      notifyExit: true,
      color: 'pink',
    });

    const commands = await locationService.ingestOwntracksPayload(
      'nathaly',
      { _type: 'location', lat: CASA_LAT, lon: CASA_LNG, acc: 10 },
      now(),
    );

    expect(failingPush.notifyPartner).toHaveBeenCalledTimes(1);
    expect(commands).toHaveLength(1);
    expect(commands[0]?.action).toBe('setWaypoints');
  });

  it('guards _type: transition with accuracy <= 100m while allowing omitted acc', async () => {
    const { locationService, notifySpy, now, advanceMs } =
      await setupLocationFixture();

    const casa = await locationService.createSavedPlace({
      name: 'Casa',
      lat: CASA_LAT,
      lng: CASA_LNG,
      radiusMeters: 150,
      notifyEnter: true,
      notifyExit: true,
      color: 'pink',
    });

    // Cell-tower jump with acc: 180 (> 100m) -> 0 alerts, still not inside Casa.
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'transition',
        event: 'enter',
        rid: casa.id,
        lat: CASA_LAT,
        lon: CASA_LNG,
        acc: 180,
      },
      now(),
    );
    expect(notifySpy).toHaveBeenCalledTimes(0);
    expect(
      (await locationService.getOverview()).partners.find(
        (p) => p.username === 'nathaly',
      )?.insidePlaceIds,
    ).toEqual([]);

    // Omitted acc (CoreLocation native geofence) -> fires enter alert normally.
    advanceMs(10_000);
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'transition',
        event: 'enter',
        rid: casa.id,
      },
      now(),
    );
    expect(notifySpy).toHaveBeenCalledTimes(1);
    expect(notifySpy.mock.calls[0]?.[0].title).toContain('chegou em Casa');

    // Leave transition with acc: 180 -> 0 exit alerts, stays inside Casa.
    advanceMs(5 * 60_000);
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'transition',
        event: 'leave',
        rid: casa.id,
        lat: shiftNorth(CASA_LAT, 300),
        lon: CASA_LNG,
        acc: 180,
      },
      now(),
    );
    expect(notifySpy).toHaveBeenCalledTimes(1);
    expect(
      (await locationService.getOverview()).partners.find(
        (p) => p.username === 'nathaly',
      )?.insidePlaceIds,
    ).toEqual([casa.id]);

    // Leave transition with acc: 20 (<= 100m) -> fires exit alert normally.
    advanceMs(10_000);
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'transition',
        event: 'leave',
        rid: casa.id,
        lat: shiftNorth(CASA_LAT, 300),
        lon: CASA_LNG,
        acc: 20,
      },
      now(),
    );
    expect(notifySpy).toHaveBeenCalledTimes(2);
    expect(notifySpy.mock.calls[1]?.[0].title).toContain('saiu de Casa');
  });

  it('serializes concurrent transition + location pings per user and never lets pings overwrite sharingPaused', async () => {
    const { locationService, notifySpy, now } = await setupLocationFixture();

    const casa = await locationService.createSavedPlace({
      name: 'Casa',
      lat: CASA_LAT,
      lng: CASA_LNG,
      radiusMeters: 150,
      notifyEnter: true,
      notifyExit: true,
      color: 'pink',
    });

    // Concurrent _type: 'transition' (enter) + _type: 'location' inside radius -> exactly 1 alert.
    await Promise.all([
      locationService.ingestOwntracksPayload(
        'nathaly',
        {
          _type: 'transition',
          event: 'enter',
          rid: casa.id,
          lat: CASA_LAT,
          lon: CASA_LNG,
          acc: 15,
        },
        now(),
      ),
      locationService.ingestOwntracksPayload(
        'nathaly',
        {
          _type: 'location',
          lat: CASA_LAT,
          lon: CASA_LNG,
          acc: 15,
        },
        now(),
      ),
    ]);
    expect(notifySpy).toHaveBeenCalledTimes(1);

    // Concurrent ping + setSharingPaused(true) must never revert sharingPaused back to false.
    await Promise.all([
      locationService.ingestOwntracksPayload(
        'nathaly',
        {
          _type: 'location',
          lat: shiftNorth(CASA_LAT, 400),
          lon: CASA_LNG,
          acc: 10,
          batt: 60,
        },
        now(),
      ),
      locationService.setSharingPaused('nathaly', true),
    ]);
    const afterRace = (await locationService.getOverview()).partners.find(
      (p) => p.username === 'nathaly',
    )!;
    expect(afterRace).toMatchObject({
      sharingPaused: true,
      lat: null,
      lng: null,
      accuracy: null,
      battery: null,
      insidePlaceIds: [],
      insidePlaceNames: [],
    });

    // Subsequent ping while paused also preserves sharingPaused === true.
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'location',
        lat: CASA_LAT,
        lon: CASA_LNG,
        acc: 10,
        batt: 55,
      },
      now(),
    );
    expect(
      (await locationService.getOverview()).partners.find(
        (p) => p.username === 'nathaly',
      )?.sharingPaused,
    ).toBe(true);
  });

  it('ignores out-of-order delayed location and transition pings for live state, WS, and geofence alerts while still logging history and draining commands', async () => {
    const {
      locationService,
      locationRepo,
      thiagoUser,
      nathalyUser,
      thiagoSocket,
      nathalySocket,
      notifySpy,
      now,
      advanceMs,
    } = await setupLocationFixture();

    const casa = await locationService.createSavedPlace({
      name: 'Casa',
      lat: CASA_LAT,
      lng: CASA_LNG,
      radiusMeters: 150,
      notifyEnter: true,
      notifyExit: true,
      color: 'pink',
    });

    // Clear initial waypoints sync flag.
    await locationService.ingestOwntracksPayload('nathaly', { _type: 'lwt' }, now());

    // Seed an expired history row for Thiago (> 7 days old) to verify per-user pruning.
    const eightDaysAgo = new Date(now().getTime() - 8 * 24 * 60 * 60 * 1000);
    locationRepo.seedHistoryEntry({
      userId: thiagoUser.id,
      lat: CASA_LAT,
      lng: CASA_LNG,
      accuracy: 10,
      battery: 90,
      recordedAt: eightDaysAgo,
    });
    locationRepo.seedHistoryEntry({
      userId: nathalyUser.id,
      lat: CASA_LAT,
      lng: CASA_LNG,
      accuracy: 10,
      battery: 90,
      recordedAt: eightDaysAgo,
    });

    // Current fresh ping: Nathaly is 500m north of Casa (outside) at t = 12:00:00Z.
    const freshLat = shiftNorth(CASA_LAT, 500);
    const freshTst = Math.floor(now().getTime() / 1000);
    await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'location',
        lat: freshLat,
        lon: CASA_LNG,
        acc: 12,
        batt: 80,
        tst: freshTst,
      },
      now(),
    );
    expect(notifySpy).toHaveBeenCalledTimes(0);

    // Queue a remote command so we verify delayed pings still drain it.
    await locationService.requestPartnerRefresh('thiago');
    thiagoSocket.clear();
    nathalySocket.clear();

    // Advance wall clock by 2 minutes; delayed _type: 'location' arrives with tst 10 minutes OLDER,
    // right inside Casa! Must NOT overwrite live state, emit WS, or fire geofence alert.
    advanceMs(2 * 60_000);
    const oldLocTst = freshTst - 600;
    const delayedLocCmds = await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'location',
        lat: CASA_LAT,
        lon: CASA_LNG,
        acc: 8,
        batt: 42,
        tst: oldLocTst,
      },
      now(),
    );
    expect(delayedLocCmds.map((c) => c.action)).toEqual(['reportLocation']);
    expect(notifySpy).toHaveBeenCalledTimes(0);
    expect(thiagoSocket.events()).toEqual([]);
    expect(nathalySocket.events()).toEqual([]);

    let nathalyState = (await locationService.getOverview()).partners.find(
      (p) => p.username === 'nathaly',
    )!;
    expect(nathalyState.lat).toBeCloseTo(freshLat, 6);
    expect(nathalyState.battery).toBe(80);
    expect(nathalyState.accuracy).toBe(12);
    expect(nathalyState.insidePlaceIds).toEqual([]);
    expect(nathalyState.recordedAt).toBe(new Date(freshTst * 1000).toISOString());

    // Queue another command and send a delayed _type: 'transition' enter with coordinates inside Casa.
    await locationService.requestPartnerRefresh('thiago');
    const oldTransTst = freshTst - 300;
    const delayedTransCmds = await locationService.ingestOwntracksPayload(
      'nathaly',
      {
        _type: 'transition',
        event: 'enter',
        rid: casa.id,
        lat: CASA_LAT,
        lon: CASA_LNG,
        acc: 10,
        tst: oldTransTst,
      },
      now(),
    );
    expect(delayedTransCmds.map((c) => c.action)).toEqual(['reportLocation']);
    expect(notifySpy).toHaveBeenCalledTimes(0);
    expect(thiagoSocket.events()).toEqual([]);
    expect(nathalySocket.events()).toEqual([]);

    nathalyState = (await locationService.getOverview()).partners.find(
      (p) => p.username === 'nathaly',
    )!;
    expect(nathalyState.lat).toBeCloseTo(freshLat, 6);
    expect(nathalyState.insidePlaceIds).toEqual([]);
    expect(nathalyState.recordedAt).toBe(new Date(freshTst * 1000).toISOString());

    // Both delayed coordinate readings were persisted to location_history,
    // Nathaly's >7d row was pruned, and Thiago's row remained untouched (per-user prune).
    const history = locationRepo.getHistory();
    expect(
      history.filter((entry) => entry.userId === nathalyUser.id).map((h) => h.recordedAt.getTime()),
    ).toEqual([freshTst * 1000, oldLocTst * 1000, oldTransTst * 1000]);
    expect(
      history.filter((entry) => entry.userId === thiagoUser.id),
    ).toHaveLength(1);
  });

  it('drains saved places atomically inside drainPendingCommands without issuing a separate listSavedPlaces call and enables auth: true in .otrc', async () => {
    const { locationService, locationRepo, now } = await setupLocationFixture();

    await locationService.createSavedPlace({
      name: 'Casa',
      lat: CASA_LAT,
      lng: CASA_LNG,
      radiusMeters: 150,
      notifyEnter: true,
      notifyExit: true,
      color: 'pink',
    });

    const listPlacesSpy = vi.spyOn(locationRepo, 'listSavedPlaces');
    const commands = await locationService.ingestOwntracksPayload(
      'thiago',
      { _type: 'status' },
      now(),
    );
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatchObject({ _type: 'cmd', action: 'setWaypoints' });
    expect(listPlacesSpy).not.toHaveBeenCalled();

    expect(locationService.buildOtrcConfig('thiago')).toMatchObject({
      _type: 'configuration',
      auth: true,
      username: 'thiago',
    });
  });

  it('returns false/null cleanly for non-UUID place identifiers', async () => {
    const { locationService } = await setupLocationFixture();
    expect(
      await locationService.updateSavedPlace('not-a-uuid', { name: 'Novo' }),
    ).toBeNull();
    expect(await locationService.deleteSavedPlace('not-a-uuid')).toBe(false);
    expect(
      await locationService.updateSavedPlace(randomUUID(), { name: 'Novo' }),
    ).toBeNull();
    expect(await locationService.deleteSavedPlace(randomUUID())).toBe(false);
  });
});
