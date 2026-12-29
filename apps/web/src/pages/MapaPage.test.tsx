import {
  MAX_SAVED_PLACES,
  type LocationOverviewDto,
  type PartnerAvatarProfile,
  type PartnerLocationDto,
  type SavedPlaceDto,
} from '@nos/shared';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { RealtimeProvider } from '../context/RealtimeContext';
import { MapaPage } from './MapaPage';

/* -------------------------------------------------------------------------- */
/* Leaflet Mock                                                               */
/* -------------------------------------------------------------------------- */

const leafletMockState = vi.hoisted(() => {
  type MapEventHandler = (event: { latlng: { lat: number; lng: number } }) => void;

  const mapListeners = new Map<string, Set<MapEventHandler>>();

  const mapInstance = {
    setView: vi.fn().mockReturnThis(),
    fitBounds: vi.fn().mockReturnThis(),
    remove: vi.fn(),
    on: vi.fn((eventName: string, handler: MapEventHandler) => {
      let set = mapListeners.get(eventName);
      if (!set) {
        set = new Set();
        mapListeners.set(eventName, set);
      }
      set.add(handler);
      return mapInstance;
    }),
    off: vi.fn((eventName: string, handler?: MapEventHandler) => {
      if (!handler) {
        mapListeners.delete(eventName);
      } else {
        mapListeners.get(eventName)?.delete(handler);
      }
      return mapInstance;
    }),
    invalidateSize: vi.fn().mockReturnThis(),
  };

  function createMockLayerGroup() {
    const layers: unknown[] = [];
    const group = {
      addTo: vi.fn(() => group),
      clearLayers: vi.fn(() => {
        layers.length = 0;
        return group;
      }),
      addLayer: vi.fn((layer: unknown) => {
        layers.push(layer);
        return group;
      }),
      getLayers: () => layers,
    };
    return group;
  }

  const tileLayers: Array<{ url: string; options: unknown }> = [];
  const divIcons: Array<{ html?: string | Element | false; [key: string]: unknown }> = [];
  const markers: Array<{
    latlng: [number, number];
    options: unknown;
    popupContent?: unknown;
    bindPopup: ReturnType<typeof vi.fn>;
  }> = [];
  const circles: Array<{
    latlng: [number, number];
    options: Record<string, unknown>;
    tooltipContent?: unknown;
    bindTooltip: ReturnType<typeof vi.fn>;
  }> = [];
  const layerGroups: Array<ReturnType<typeof createMockLayerGroup>> = [];

  const reset = () => {
    mapListeners.clear();
    tileLayers.length = 0;
    divIcons.length = 0;
    markers.length = 0;
    circles.length = 0;
    layerGroups.length = 0;
    mapInstance.setView.mockClear();
    mapInstance.fitBounds.mockClear();
    mapInstance.remove.mockClear();
    mapInstance.on.mockClear();
    mapInstance.off.mockClear();
    mapInstance.invalidateSize.mockClear();
    mapMock.mockClear();
    tileLayerMock.mockClear();
    divIconMock.mockClear();
    markerMock.mockClear();
    circleMock.mockClear();
    layerGroupMock.mockClear();
    latLngBoundsMock.mockClear();
  };

  const emitMapEvent = (eventName: string, lat: number, lng: number) => {
    const set = mapListeners.get(eventName);
    if (!set) {
      return;
    }
    for (const handler of set) {
      handler({ latlng: { lat, lng } });
    }
  };

  const mapMock = vi.fn(() => mapInstance);
  const tileLayerMock = vi.fn((url: string, options: unknown) => {
    const layer = {
      url,
      options,
      addTo: vi.fn(() => layer),
    };
    tileLayers.push({ url, options });
    return layer;
  });
  const divIconMock = vi.fn(
    (options: { html?: string | Element | false; [key: string]: unknown }) => {
      divIcons.push(options);
      return { options };
    },
  );
  const markerMock = vi.fn((latlng: [number, number], options: unknown) => {
    const entry: {
      latlng: [number, number];
      options: unknown;
      popupContent?: unknown;
      bindPopup: ReturnType<typeof vi.fn>;
      addTo: ReturnType<typeof vi.fn>;
    } = {
      latlng,
      options,
      bindPopup: vi.fn((content: unknown) => {
        entry.popupContent = content;
        return entry;
      }),
      addTo: vi.fn((target?: { addLayer?: (l: unknown) => void }) => {
        target?.addLayer?.(entry);
        return entry;
      }),
    };
    markers.push(entry);
    return entry;
  });
  const circleMock = vi.fn(
    (latlng: [number, number], options: Record<string, unknown>) => {
      const entry: {
        latlng: [number, number];
        options: Record<string, unknown>;
        tooltipContent?: unknown;
        bindTooltip: ReturnType<typeof vi.fn>;
        addTo: ReturnType<typeof vi.fn>;
      } = {
        latlng,
        options,
        bindTooltip: vi.fn((content: unknown) => {
          entry.tooltipContent = content;
          return entry;
        }),
        addTo: vi.fn((target?: { addLayer?: (l: unknown) => void }) => {
          target?.addLayer?.(entry);
          return entry;
        }),
      };
      circles.push(entry);
      return entry;
    },
  );
  const layerGroupMock = vi.fn(() => {
    const group = createMockLayerGroup();
    layerGroups.push(group);
    return group;
  });
  const latLngBoundsMock = vi.fn((points: Array<[number, number]>) => ({
    points,
    isValid: () => points.length > 0,
    pad: vi.fn().mockReturnThis(),
  }));

  return {
    mapInstance,
    tileLayers,
    divIcons,
    markers,
    circles,
    layerGroups,
    mapMock,
    tileLayerMock,
    divIconMock,
    markerMock,
    circleMock,
    layerGroupMock,
    latLngBoundsMock,
    reset,
    emitMapEvent,
  };
});

vi.mock('leaflet/dist/leaflet.css', () => ({}));

vi.mock('leaflet', () => ({
  default: {
    map: leafletMockState.mapMock,
    tileLayer: leafletMockState.tileLayerMock,
    divIcon: leafletMockState.divIconMock,
    marker: leafletMockState.markerMock,
    circle: leafletMockState.circleMock,
    layerGroup: leafletMockState.layerGroupMock,
    latLngBounds: leafletMockState.latLngBoundsMock,
  },
  map: leafletMockState.mapMock,
  tileLayer: leafletMockState.tileLayerMock,
  divIcon: leafletMockState.divIconMock,
  marker: leafletMockState.markerMock,
  circle: leafletMockState.circleMock,
  layerGroup: leafletMockState.layerGroupMock,
  latLngBounds: leafletMockState.latLngBoundsMock,
}));

/* -------------------------------------------------------------------------- */
/* WebSocket Mock & Fixtures                                                  */
/* -------------------------------------------------------------------------- */

class MockWebSocket {
  static OPEN = 1;
  static instances: MockWebSocket[] = [];

  url: string;
  readyState = 1;
  sent: unknown[] = [];
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }

  close() {
    this.readyState = 3;
  }

  triggerOpen() {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }

  emitMessage(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent);
  }
}

const originalWebSocket = globalThis.WebSocket;

const thiagoUser = {
  id: 'u-thiago',
  username: 'thiago' as const,
  displayName: 'Thiago',
};

const avatarProfiles: PartnerAvatarProfile[] = [
  {
    username: 'thiago',
    displayName: 'Thiago',
    avatarMediaId: 'media-avatar-t',
    avatarUrl: '/api/media/media-avatar-t',
    activeFrame: {
      id: '00000000-0000-4000-a000-000000000001',
      name: 'Neon Rosa',
      isPreset: true,
      config: {
        borderStyle: 'glow',
        primaryColor: '#FF4D94',
        secondaryColor: '#FF85B8',
        thickness: 3,
        glowIntensity: 12,
        badgeText: 'T+',
      },
      overlayMediaId: null,
      overlayUrl: null,
      createdAt: '2026-12-28T10:00:00.000Z',
    },
  },
  {
    username: 'nathaly',
    displayName: 'Nathaly',
    avatarMediaId: 'media-avatar-n',
    avatarUrl: '/api/media/media-avatar-n',
    activeFrame: null,
  },
];

const casaPlace: SavedPlaceDto = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Casa',
  lat: -23.5505,
  lng: -46.6333,
  radiusMeters: 150,
  notifyEnter: true,
  notifyExit: true,
  color: 'green',
  createdAt: '2026-12-28T10:00:00.000Z',
};

const trabalhoPlace: SavedPlaceDto = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Trabalho',
  lat: -23.5614,
  lng: -46.6559,
  radiusMeters: 200,
  notifyEnter: true,
  notifyExit: false,
  color: 'blue',
  createdAt: '2026-12-28T10:05:00.000Z',
};

function makePartners(): PartnerLocationDto[] {
  const recentIso = new Date(Date.now() - 2 * 60_000).toISOString();
  return [
    {
      userId: 'u-thiago',
      username: 'thiago',
      displayName: 'Thiago',
      lat: -23.5505,
      lng: -46.6333,
      accuracy: 12,
      battery: 88,
      recordedAt: recentIso,
      sharingPaused: false,
      insidePlaceIds: [casaPlace.id],
      insidePlaceNames: [casaPlace.name],
      updatedAt: recentIso,
    },
    {
      userId: 'u-nathaly',
      username: 'nathaly',
      displayName: 'Nathaly',
      lat: -23.5614,
      lng: -46.6559,
      accuracy: 18,
      battery: 64,
      recordedAt: recentIso,
      sharingPaused: false,
      insidePlaceIds: [trabalhoPlace.id],
      insidePlaceNames: [trabalhoPlace.name],
      updatedAt: recentIso,
    },
  ];
}

function makeOverview(
  overrides: Partial<LocationOverviewDto> = {},
): LocationOverviewDto {
  return {
    partners: makePartners(),
    distanceMeters: 2600,
    savedPlaces: [casaPlace, trabalhoPlace],
    maxSavedPlaces: MAX_SAVED_PLACES,
    ...overrides,
  };
}

function renderMapa() {
  return render(
    <MemoryRouter initialEntries={['/app/mapa']}>
      <AuthProvider>
        <RealtimeProvider>
          <MapaPage />
        </RealtimeProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  leafletMockState.reset();
  MockWebSocket.instances = [];
  globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
});

afterEach(() => {
  vi.restoreAllMocks();
  globalThis.WebSocket = originalWebSocket;
});

describe('MapaPage', () => {
  it('loads overview and avatars, displays partners/distance/counter, initializes dark Leaflet map, and calls map.remove() on unmount', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/location/overview') {
        return new Response(JSON.stringify(makeOverview()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/avatars/profiles') {
        return new Response(JSON.stringify({ profiles: avatarProfiles }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    const { unmount } = renderMapa();

    expect(
      await screen.findByRole('heading', { name: /^mapa$/i }),
    ).toBeInTheDocument();

    // Partner cards & live place badges
    const thiagoCard = await screen.findByRole('article', {
      name: /status de thiago/i,
    });
    expect(within(thiagoCard).getByText('Em Casa')).toBeInTheDocument();
    expect(within(thiagoCard).getByText('88%')).toBeInTheDocument();
    expect(within(thiagoCard).getByText(/há 2 min/i)).toBeInTheDocument();

    const nathalyCard = screen.getByRole('article', {
      name: /status de nathaly/i,
    });
    expect(within(nathalyCard).getByText('Em Trabalho')).toBeInTheDocument();
    expect(within(nathalyCard).getByText('64%')).toBeInTheDocument();

    // Distance between partners
    expect(screen.getByText('2,6 km')).toBeInTheDocument();

    // Places counter
    expect(screen.getByText('2 / 20')).toBeInTheDocument();

    // Leaflet dark tile layer & map container created
    await waitFor(() => {
      expect(leafletMockState.mapMock).toHaveBeenCalledTimes(1);
    });
    expect(leafletMockState.tileLayers[0]?.url).toBe(
      'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    );
    expect(leafletMockState.markers).toHaveLength(2);
    expect(leafletMockState.circles).toHaveLength(2);
    const mapShell = screen
      .getByTestId('leaflet-map-container')
      .closest('.nos-map-shell');
    expect(mapShell).toHaveClass('isolate', 'z-0');

    // Requested both overview and avatar profiles
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/location/overview',
      expect.objectContaining({ credentials: 'include' }),
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/avatars/profiles',
      expect.objectContaining({ credentials: 'include' }),
    );

    // Clean teardown
    unmount();
    expect(leafletMockState.mapInstance.remove).toHaveBeenCalledTimes(1);
  });

  it('updates partner status, distance, and Leaflet markers live on location_update WebSocket event', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/location/overview') {
        return new Response(JSON.stringify(makeOverview()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/avatars/profiles') {
        return new Response(JSON.stringify({ profiles: avatarProfiles }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    renderMapa();

    await screen.findByText('2,6 km');
    await waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(1);
    });

    const socket = MockWebSocket.instances[0]!;
    const nowIso = new Date().toISOString();

    act(() => {
      socket.triggerOpen();
      socket.emitMessage({
        type: 'location_update',
        partner: {
          userId: 'u-nathaly',
          username: 'nathaly',
          displayName: 'Nathaly',
          lat: -23.5508,
          lng: -46.6335,
          accuracy: 8,
          battery: 61,
          recordedAt: nowIso,
          sharingPaused: false,
          insidePlaceIds: [casaPlace.id],
          insidePlaceNames: [casaPlace.name],
          updatedAt: nowIso,
        },
        distanceMeters: 42,
      });
    });

    const nathalyCard = await screen.findByRole('article', {
      name: /status de nathaly/i,
    });
    expect(within(nathalyCard).getByText('Em Casa')).toBeInTheDocument();
    expect(within(nathalyCard).getByText('61%')).toBeInTheDocument();
    expect(screen.getByText('42 m')).toBeInTheDocument();
  });

  it('finishes loading, renders saved places and both partners, and preserves a WS location_update received while initial overview is pending', async () => {
    let resolveOverview!: (response: Response) => void;
    const overviewPromise = new Promise<Response>((resolve) => {
      resolveOverview = resolve;
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/location/overview') {
        return overviewPromise;
      }
      if (url === '/api/avatars/profiles') {
        return new Response(JSON.stringify({ profiles: avatarProfiles }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    renderMapa();

    // Still loading while overview request is pending
    expect(
      await screen.findByText(/carregando mapa e locais salvos/i),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(1);
    });

    const socket = MockWebSocket.instances[0]!;
    const freshIso = new Date().toISOString();

    act(() => {
      socket.triggerOpen();
      socket.emitMessage({
        type: 'location_update',
        partner: {
          userId: 'u-nathaly',
          username: 'nathaly',
          displayName: 'Nathaly',
          lat: -23.5508,
          lng: -46.6335,
          accuracy: 6,
          battery: 55,
          recordedAt: freshIso,
          sharingPaused: false,
          insidePlaceIds: [casaPlace.id],
          insidePlaceNames: [casaPlace.name],
          updatedAt: freshIso,
        },
        distanceMeters: 35,
      });
    });

    // Now resolve the older in-flight overview response (Nathaly still at Trabalho / 64%, distance 2,6 km)
    await act(async () => {
      resolveOverview(
        new Response(JSON.stringify(makeOverview()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await overviewPromise;
    });

    // 1. Loading must finish cleanly
    await waitFor(() => {
      expect(
        screen.queryByText(/carregando mapa e locais salvos/i),
      ).not.toBeInTheDocument();
    });

    // 2. Saved places and both partners render cleanly
    expect(screen.getByText('2 / 20')).toBeInTheDocument();
    expect(screen.getByText('Casa')).toBeInTheDocument();
    expect(screen.getByText('Trabalho')).toBeInTheDocument();

    const thiagoCard = screen.getByRole('article', {
      name: /status de thiago/i,
    });
    expect(within(thiagoCard).getByText('Em Casa')).toBeInTheDocument();
    expect(within(thiagoCard).getByText('88%')).toBeInTheDocument();

    // 3. Fresher WS update for Nathaly & distance must NOT be overwritten by stale overview
    const nathalyCard = screen.getByRole('article', {
      name: /status de nathaly/i,
    });
    expect(within(nathalyCard).getByText('Em Casa')).toBeInTheDocument();
    expect(within(nathalyCard).getByText('55%')).toBeInTheDocument();
    expect(within(nathalyCard).queryByText('64%')).not.toBeInTheDocument();
    expect(within(nathalyCard).queryByText('Em Trabalho')).not.toBeInTheDocument();
    expect(screen.getByText('35 m')).toBeInTheDocument();
    expect(screen.queryByText('2,6 km')).not.toBeInTheDocument();
  });

  it('toggles sharing pause via PATCH /api/location/sharing and requests refresh via POST /api/location/request-refresh', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/auth/me') {
          return new Response(JSON.stringify({ user: thiagoUser }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/location/overview') {
          return new Response(JSON.stringify(makeOverview()), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/avatars/profiles') {
          return new Response(JSON.stringify({ profiles: avatarProfiles }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/location/sharing' && init?.method === 'PATCH') {
          return new Response(JSON.stringify({ sharingPaused: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/location/request-refresh' && init?.method === 'POST') {
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderMapa();

    const pauseBtn = await screen.findByRole('button', {
      name: /pausar compartilhamento/i,
    });
    expect(pauseBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(pauseBtn);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/location/sharing',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ sharingPaused: true }),
        }),
      );
    });

    expect(
      await screen.findByRole('button', { name: /retomar compartilhamento/i }),
    ).toHaveAttribute('aria-pressed', 'true');
    const thiagoCard = screen.getByRole('article', {
      name: /status de thiago/i,
    });
    expect(
      within(thiagoCard).getByText(/compartilhamento pausado/i),
    ).toBeInTheDocument();
    expect(within(thiagoCard).queryByText('Em Casa')).not.toBeInTheDocument();
    expect(within(thiagoCard).queryByText('88%')).not.toBeInTheDocument();
    expect(within(thiagoCard).queryByText('±12 m')).not.toBeInTheDocument();
    expect(screen.queryByText('2,6 km')).not.toBeInTheDocument();
    expect(screen.getByText('Indisponível')).toBeInTheDocument();
    expect(leafletMockState.layerGroups[1]?.getLayers()).toHaveLength(1);

    const refreshBtn = screen.getByRole('button', {
      name: /pedir atualização/i,
    });
    await user.click(refreshBtn);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/location/request-refresh',
        expect.objectContaining({ method: 'POST' }),
      );
    });
    expect(
      await screen.findByText(/pedido de atualização enviado/i),
    ).toBeInTheDocument();
  });

  it('re-fetches /api/location/overview on resume to restore coordinates and distance without waiting for a WS event', async () => {
    let overviewCalls = 0;
    const pausedPartners = makePartners().map((partner) =>
      partner.username === 'thiago'
        ? {
            ...partner,
            lat: null,
            lng: null,
            accuracy: null,
            battery: null,
            sharingPaused: true,
            insidePlaceIds: [],
            insidePlaceNames: [],
          }
        : partner,
    );

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/location/overview') {
        overviewCalls += 1;
        if (overviewCalls === 1) {
          return new Response(
            JSON.stringify(
              makeOverview({
                partners: pausedPartners,
                distanceMeters: null,
              }),
            ),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify(makeOverview()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/avatars/profiles') {
        return new Response(JSON.stringify({ profiles: avatarProfiles }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/location/sharing' && init?.method === 'PATCH') {
        return new Response(JSON.stringify({ sharingPaused: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderMapa();

    const resumeBtn = await screen.findByRole('button', {
      name: /retomar compartilhamento/i,
    });
    expect(resumeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Indisponível')).toBeInTheDocument();
    expect(leafletMockState.layerGroups[1]?.getLayers()).toHaveLength(1);

    await user.click(resumeBtn);

    expect(
      await screen.findByRole('button', { name: /pausar compartilhamento/i }),
    ).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() => {
      expect(overviewCalls).toBe(2);
    });

    const thiagoCard = screen.getByRole('article', {
      name: /status de thiago/i,
    });
    expect(await within(thiagoCard).findByText('Em Casa')).toBeInTheDocument();
    expect(within(thiagoCard).getByText('88%')).toBeInTheDocument();
    expect(screen.getByText('2,6 km')).toBeInTheDocument();
    expect(leafletMockState.layerGroups[1]?.getLayers()).toHaveLength(2);
  });

  it('clears distanceMeters instead of showing stale overview distance when partner pauses via WS mid-flight during resume', async () => {
    let overviewCalls = 0;
    let resolveResumeOverview!: (res: Response) => void;
    const resumeOverviewPromise = new Promise<Response>((resolve) => {
      resolveResumeOverview = resolve;
    });

    const pausedThiagoPartners = makePartners().map((partner) =>
      partner.username === 'thiago'
        ? {
            ...partner,
            lat: null,
            lng: null,
            accuracy: null,
            battery: null,
            sharingPaused: true,
            insidePlaceIds: [],
            insidePlaceNames: [],
          }
        : partner,
    );

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/location/overview') {
        overviewCalls += 1;
        if (overviewCalls === 1) {
          return new Response(
            JSON.stringify(
              makeOverview({
                partners: pausedThiagoPartners,
                distanceMeters: null,
              }),
            ),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return resumeOverviewPromise;
      }
      if (url === '/api/avatars/profiles') {
        return new Response(JSON.stringify({ profiles: avatarProfiles }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/location/sharing' && init?.method === 'PATCH') {
        return new Response(JSON.stringify({ sharingPaused: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderMapa();

    const resumeBtn = await screen.findByRole('button', {
      name: /retomar compartilhamento/i,
    });
    await waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(1);
    });
    const socket = MockWebSocket.instances[0]!;
    act(() => {
      socket.triggerOpen();
    });

    await user.click(resumeBtn);
    await waitFor(() => {
      expect(overviewCalls).toBe(2);
    });

    // While resume overview is still in flight, Nathaly pauses sharing over WS
    act(() => {
      socket.emitMessage({
        type: 'location_update',
        partner: {
          userId: 'u-nathaly',
          username: 'nathaly',
          displayName: 'Nathaly',
          lat: null,
          lng: null,
          accuracy: null,
          battery: null,
          recordedAt: new Date().toISOString(),
          sharingPaused: true,
          insidePlaceIds: [],
          insidePlaceNames: [],
          updatedAt: new Date().toISOString(),
        },
        distanceMeters: null,
      });
    });

    // Now the stale overview resolves with BOTH partners unpaused and distanceMeters: 2600
    await act(async () => {
      resolveResumeOverview(
        new Response(JSON.stringify(makeOverview()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await resumeOverviewPromise;
    });

    expect(screen.queryByText('2,6 km')).not.toBeInTheDocument();
    expect(screen.getByText('Indisponível')).toBeInTheDocument();
  });

  it('creates a saved place using map-click coordinates, edits, and deletes with inline confirmation', async () => {
    const createdPlace: SavedPlaceDto = {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Academia',
      lat: -23.570123,
      lng: -46.640456,
      radiusMeters: 250,
      notifyEnter: true,
      notifyExit: false,
      color: 'pink',
      createdAt: '2026-12-28T12:00:00.000Z',
    };

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/auth/me') {
          return new Response(JSON.stringify({ user: thiagoUser }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/location/overview') {
          return new Response(JSON.stringify(makeOverview()), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/avatars/profiles') {
          return new Response(JSON.stringify({ profiles: avatarProfiles }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/location/places' && init?.method === 'POST') {
          return new Response(JSON.stringify(createdPlace), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (
          url === `/api/location/places/${createdPlace.id}` &&
          init?.method === 'PATCH'
        ) {
          return new Response(
            JSON.stringify({ ...createdPlace, name: 'Academia Nova' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (
          url === `/api/location/places/${createdPlace.id}` &&
          init?.method === 'DELETE'
        ) {
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(null, { status: 404 });
      });

    const user = userEvent.setup();
    renderMapa();

    await screen.findByText('2 / 20');
    await user.click(screen.getByRole('button', { name: /adicionar local/i }));

    await user.type(screen.getByLabelText(/nome do local/i), 'Academia');

    // Simulate clicking on Leaflet map to populate coordinates
    act(() => {
      leafletMockState.emitMapEvent('click', -23.570123, -46.640456);
    });
    expect(screen.getByLabelText(/latitude/i)).toHaveValue(-23.570123);
    expect(screen.getByLabelText(/longitude/i)).toHaveValue(-46.640456);

    fireEvent.change(screen.getByLabelText(/raio/i), {
      target: { value: '250' },
    });
    expect(screen.getByText('250 m')).toBeInTheDocument();

    // Uncheck Avisar ao sair
    await user.click(screen.getByLabelText(/avisar ao sair/i));

    await user.click(screen.getByRole('button', { name: /salvar local/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/location/places',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            name: 'Academia',
            lat: -23.570123,
            lng: -46.640456,
            radiusMeters: 250,
            notifyEnter: true,
            notifyExit: false,
            color: 'pink',
          }),
        }),
      );
    });

    expect(await screen.findByText('3 / 20')).toBeInTheDocument();
    expect(screen.getByText('Academia')).toBeInTheDocument();

    // Edit
    await user.click(screen.getByRole('button', { name: /editar academia/i }));
    const nameInput = screen.getByLabelText(/nome do local/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Academia Nova');
    await user.click(
      screen.getByRole('button', { name: /salvar alterações/i }),
    );
    expect(await screen.findByText('Academia Nova')).toBeInTheDocument();

    // Delete with inline confirmation
    await user.click(
      screen.getByRole('button', { name: /excluir academia nova/i }),
    );
    await user.click(screen.getByRole('button', { name: /^confirmar$/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        `/api/location/places/${createdPlace.id}`,
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
    expect(await screen.findByText('2 / 20')).toBeInTheDocument();
    expect(screen.queryByText('Academia Nova')).not.toBeInTheDocument();
  });

  it('disables add button at 20 / 20 places and displays iPhone 17 Pro + Galaxy S OwnTracks setup guide with .otrc download link', async () => {
    const twentyPlaces: SavedPlaceDto[] = Array.from(
      { length: MAX_SAVED_PLACES },
      (_, idx) => ({
        id: `00000000-0000-4000-c000-${String(idx).padStart(12, '0')}`,
        name: `Local ${idx + 1}`,
        lat: -23.55 - idx * 0.001,
        lng: -46.63 - idx * 0.001,
        radiusMeters: 150,
        notifyEnter: true,
        notifyExit: true,
        color: 'blue',
        createdAt: '2026-12-28T10:00:00.000Z',
      }),
    );

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/location/overview') {
        return new Response(
          JSON.stringify(makeOverview({ savedPlaces: twentyPlaces })),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/avatars/profiles') {
        return new Response(JSON.stringify({ profiles: avatarProfiles }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    renderMapa();

    expect(await screen.findByText('20 / 20')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /adicionar local/i }),
    ).toBeDisabled();
    expect(screen.getByText(/limite de 20 locais/i)).toBeInTheDocument();

    // OwnTracks setup panel
    expect(
      screen.getByRole('heading', { name: /iPhone 17 Pro \(App Store\)/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /Samsung Galaxy S \(Google Play\)/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Bateria: Sem restrições/i)).toBeInTheDocument();

    const downloadBtn = screen.getByRole('button', { name: /\.otrc/i });
    expect(downloadBtn).toBeInTheDocument();
  });

  it('downloads .otrc via Blob fetch on 200 and revokes object URL without raw navigation', async () => {
    const originalCreateObjectURL = Object.getOwnPropertyDescriptor(
      URL,
      'createObjectURL',
    );
    const originalRevokeObjectURL = Object.getOwnPropertyDescriptor(
      URL,
      'revokeObjectURL',
    );
    const createObjectUrlMock = vi.fn(() => 'blob:http://localhost/otrc-1');
    const revokeObjectUrlMock = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlMock,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlMock,
    });

    const setTimeoutSpy = vi.spyOn(window, 'setTimeout');

    let capturedDownloadAttr: string | null = null;
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        capturedDownloadAttr = this.getAttribute('download');
      });

    try {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async (input) => {
          const url = typeof input === 'string' ? input : input.toString();
          if (url === '/api/auth/me') {
            return new Response(JSON.stringify({ user: thiagoUser }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (url === '/api/location/overview') {
            return new Response(JSON.stringify(makeOverview()), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (url === '/api/avatars/profiles') {
            return new Response(JSON.stringify({ profiles: avatarProfiles }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (url === '/api/location/owntracks-config') {
            return new Response(JSON.stringify({ _type: 'configuration' }), {
              status: 200,
              headers: {
                'Content-Type': 'application/json',
                'Content-Disposition': 'attachment; filename="nos-thiago.otrc"',
              },
            });
          }
          return new Response(null, { status: 404 });
        });

      const user = userEvent.setup();
      renderMapa();

      const downloadBtn = await screen.findByRole('button', { name: /\.otrc/i });
      await user.click(downloadBtn);

      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalledWith(
          '/api/location/owntracks-config',
          expect.objectContaining({ credentials: 'include' }),
        );
      });
      expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(capturedDownloadAttr).toBe('nos-thiago.otrc');
      // Must NOT revoke synchronously (breaks iOS Safari / WebKit blob downloads).
      expect(revokeObjectUrlMock).not.toHaveBeenCalled();

      const revokeTimerCall = setTimeoutSpy.mock.calls.find(
        ([, delay]) => delay === 10_000,
      );
      expect(revokeTimerCall).toBeDefined();
      const revokeCallback = revokeTimerCall?.[0];
      expect(typeof revokeCallback).toBe('function');
      if (typeof revokeCallback === 'function') {
        revokeCallback();
      }
      expect(revokeObjectUrlMock).toHaveBeenCalledWith(
        'blob:http://localhost/otrc-1',
      );
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      if (originalCreateObjectURL) {
        Object.defineProperty(URL, 'createObjectURL', originalCreateObjectURL);
      } else {
        Reflect.deleteProperty(URL, 'createObjectURL');
      }
      if (originalRevokeObjectURL) {
        Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectURL);
      } else {
        Reflect.deleteProperty(URL, 'revokeObjectURL');
      }
    }
  });

  it('shows a neutral high-contrast role="alert" inline when .otrc download returns 503', async () => {
    const originalCreateObjectURL = Object.getOwnPropertyDescriptor(
      URL,
      'createObjectURL',
    );
    const createObjectUrlMock = vi.fn(() => 'blob:http://localhost/should-not-happen');
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlMock,
    });

    try {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/auth/me') {
          return new Response(JSON.stringify({ user: thiagoUser }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/location/overview') {
          return new Response(JSON.stringify(makeOverview()), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/avatars/profiles') {
          return new Response(JSON.stringify({ profiles: avatarProfiles }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === '/api/location/owntracks-config') {
          return new Response(
            JSON.stringify({
              error: 'OwnTracks não configurado neste servidor.',
            }),
            {
              status: 503,
              headers: { 'Content-Type': 'application/json' },
            },
          );
        }
        return new Response(null, { status: 404 });
      });

      const user = userEvent.setup();
      renderMapa();

      const downloadBtn = await screen.findByRole('button', { name: /\.otrc/i });
      await user.click(downloadBtn);

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(
        /OwnTracks não configurado neste servidor/i,
      );
      expect(alert.className).not.toMatch(/pink/i);
      expect(createObjectUrlMock).not.toHaveBeenCalled();
    } finally {
      if (originalCreateObjectURL) {
        Object.defineProperty(URL, 'createObjectURL', originalCreateObjectURL);
      } else {
        Reflect.deleteProperty(URL, 'createObjectURL');
      }
    }
  });

  it('escapes / DOM-constructs user strings safely in Leaflet divIcon and tooltips (no XSS injection)', async () => {
    const xssName = '<img src=x onerror="window.__xss=1">';
    const xssPlace = '<script>window.__xss=2</script>Casa';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/location/overview') {
        return new Response(
          JSON.stringify(
            makeOverview({
              partners: [
                {
                  userId: 'u-thiago',
                  username: 'thiago',
                  displayName: xssName,
                  lat: -23.5505,
                  lng: -46.6333,
                  accuracy: 10,
                  battery: 90,
                  recordedAt: new Date().toISOString(),
                  sharingPaused: false,
                  insidePlaceIds: [casaPlace.id],
                  insidePlaceNames: [xssPlace],
                  updatedAt: new Date().toISOString(),
                },
              ],
              distanceMeters: null,
              savedPlaces: [
                {
                  ...casaPlace,
                  name: xssPlace,
                },
              ],
            }),
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/avatars/profiles') {
        return new Response(
          JSON.stringify({
            profiles: [
              {
                username: 'thiago',
                displayName: xssName,
                avatarMediaId: null,
                avatarUrl: 'javascript:alert(1)',
                activeFrame: {
                  id: 'frame-xss',
                  name: 'Evil',
                  isPreset: false,
                  config: {
                    borderStyle: 'glow',
                    primaryColor: 'red;background:url(javascript:alert(1))',
                    secondaryColor: '#FF85B8',
                    thickness: 3,
                    glowIntensity: 12,
                    badgeText: '<b>X</b>',
                  },
                  overlayMediaId: null,
                  overlayUrl: 'https://evil.example/x.png',
                  createdAt: '2026-12-28T10:00:00.000Z',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(null, { status: 404 });
    });

    renderMapa();

    await waitFor(() => {
      expect(leafletMockState.divIcons).toHaveLength(1);
    });

    const iconHtml = leafletMockState.divIcons[0]!.html;
    if (iconHtml instanceof Element) {
      expect(iconHtml.querySelector('script')).toBeNull();
      expect(iconHtml.querySelector('img')).toBeNull();
      expect(iconHtml.innerHTML).not.toContain('javascript:');
      expect(iconHtml.innerHTML).not.toContain('evil.example');
      expect(iconHtml.querySelector('b')).toBeNull();
      expect(iconHtml.textContent).toContain('<b>X</b>');
    } else {
      const asString = String(iconHtml ?? '');
      expect(asString).not.toContain('<img src=x');
      expect(asString).not.toContain('<script>');
      expect(asString).not.toContain('javascript:');
      expect(asString).not.toContain('evil.example');
    }

    const tooltip = leafletMockState.circles[0]?.tooltipContent;
    if (tooltip instanceof Element) {
      expect(tooltip.querySelector('script')).toBeNull();
      expect(tooltip.textContent).toContain(xssPlace);
    } else {
      expect(String(tooltip ?? '')).not.toContain('<script>');
    }
  });

  it('suppresses empty state on initial fetch failure with neutral error alert and retry button', async () => {
    let fail = true;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/me') {
        return new Response(JSON.stringify({ user: thiagoUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/location/overview') {
        if (fail) {
          return new Response(
            JSON.stringify({ error: 'Falha ao carregar localização' }),
            { status: 500, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify(makeOverview({ savedPlaces: [] })), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/avatars/profiles') {
        return new Response(JSON.stringify({ profiles: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });

    const user = userEvent.setup();
    renderMapa();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Falha ao carregar localização');
    expect(alert.className).not.toMatch(/pink/i);
    expect(
      screen.queryByText(/nenhum local salvo ainda/i),
    ).not.toBeInTheDocument();

    fail = false;
    await user.click(screen.getByRole('button', { name: /tentar novamente/i }));

    expect(
      await screen.findByText(/nenhum local salvo ainda/i),
    ).toBeInTheDocument();
    expect(screen.getByText('0 / 20')).toBeInTheDocument();
  });
});
