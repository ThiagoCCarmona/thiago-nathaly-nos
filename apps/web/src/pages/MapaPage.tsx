import {
  MAX_SAVED_PLACES,
  NEON_SUAVE_TOKENS,
  haversineMeters,
  type AvatarFrameDto,
  type LocationOverviewDto,
  type PartnerAvatarProfile,
  type PartnerLocationDto,
  type PlaceColor,
  type SavedPlaceDto,
} from '@nos/shared';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertCircle,
  Battery,
  BatteryLow,
  Bell,
  BellOff,
  CheckCircle2,
  Crosshair,
  Download,
  Edit3,
  Eye,
  EyeOff,
  MapPin,
  Navigation,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  FramedAvatar,
  resolveOverlayOffset,
  resolveOverlayScale,
} from '../components/FramedAvatar';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { ApiError, apiFetch } from '../lib/api';

const DEFAULT_MAP_CENTER: [number, number] = [-23.5505, -46.6333];
const DEFAULT_MAP_ZOOM = 12;
const CARTO_DARK_TILE_URL =
  'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';

const PLACE_COLORS: Record<
  PlaceColor,
  {
    label: string;
    hex: string;
    softBg: string;
    textClass: string;
  }
> = {
  pink: {
    label: 'Rosa',
    hex: NEON_SUAVE_TOKENS.pink,
    softBg: 'bg-[var(--nos-pink-soft)]',
    textClass: 'text-[var(--nos-pink-text)]',
  },
  blue: {
    label: 'Azul',
    hex: NEON_SUAVE_TOKENS.blue,
    softBg: 'bg-[var(--nos-blue-soft)]',
    textClass: 'text-[var(--nos-blue-text)]',
  },
  green: {
    label: 'Verde',
    hex: NEON_SUAVE_TOKENS.green,
    softBg: 'bg-[var(--nos-green-soft)]',
    textClass: 'text-[var(--nos-green-text)]',
  },
};

const PLACE_COLOR_OPTIONS: readonly PlaceColor[] = ['pink', 'blue', 'green'];

interface PlaceFormState {
  name: string;
  lat: string;
  lng: string;
  radiusMeters: number;
  notifyEnter: boolean;
  notifyExit: boolean;
  color: PlaceColor;
}

const EMPTY_PLACE_FORM: PlaceFormState = {
  name: '',
  lat: '',
  lng: '',
  radiusMeters: 150,
  notifyEnter: true,
  notifyExit: true,
  color: 'pink',
};

/* -------------------------------------------------------------------------- */
/* Security & Formatting Helpers                                              */
/* -------------------------------------------------------------------------- */

function isSafeHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9A-Fa-f]{6}$/.test(value);
}

function safeHexColor(value: unknown, fallback: string): string {
  return isSafeHexColor(value) ? value : fallback;
}

function isSafeMediaUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\/api\/media\/[A-Za-z0-9._-]+$/.test(value) &&
    !value.includes('..')
  );
}

function getInitial(displayName: string): string {
  const trimmed = displayName.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 1).toUpperCase() : 'N';
}

function clampNumber(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function formatPlacePresenceLabel(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return 'Em local salvo';
  }
  return /^em\b/i.test(trimmed) ? trimmed : `Em ${trimmed}`;
}

function formatPartnerStatusText(partner: PartnerLocationDto): string {
  if (partner.sharingPaused) {
    return 'Compartilhamento pausado';
  }
  if (partner.insidePlaceNames.length > 0) {
    return partner.insidePlaceNames.map(formatPlacePresenceLabel).join(' · ');
  }
  if (partner.lat !== null && partner.lng !== null) {
    return 'Fora dos locais';
  }
  return 'Sem localização ainda';
}

function formatDistance(meters: number | null): string | null {
  if (meters === null || !Number.isFinite(meters) || meters < 0) {
    return null;
  }
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
}

function formatRelativeTimestamp(iso: string | null, nowMs: number): string {
  if (!iso) {
    return 'Sem registro';
  }
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return 'Sem registro';
  }
  const diffMs = Math.max(0, nowMs - timestamp);
  if (diffMs < 60_000) {
    return 'agora mesmo';
  }
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) {
    return `há ${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `há ${hours} h`;
  }
  const days = Math.floor(hours / 24);
  return days === 1 ? 'há 1 dia' : `há ${days} dias`;
}

function formatCoordinate(value: number): string {
  return value.toFixed(6);
}

/* -------------------------------------------------------------------------- */
/* XSS-Safe Leaflet DOM Builders (textContent + strict attribute validation)  */
/* -------------------------------------------------------------------------- */

function applyFrameStyles(
  ringEl: HTMLDivElement,
  frame: AvatarFrameDto | null,
  paused: boolean,
): void {
  const config = frame?.config ?? null;
  ringEl.style.width = '44px';
  ringEl.style.height = '44px';
  ringEl.style.borderRadius = '9999px';
  ringEl.style.display = 'flex';
  ringEl.style.alignItems = 'center';
  ringEl.style.justifyContent = 'center';
  ringEl.style.boxSizing = 'border-box';
  ringEl.style.backgroundColor = NEON_SUAVE_TOKENS.canvas;

  if (paused) {
    ringEl.style.border = `2px solid ${NEON_SUAVE_TOKENS.inkSecondary}`;
    ringEl.style.opacity = '0.72';
    return;
  }

  if (!config) {
    ringEl.style.border = `2px solid ${NEON_SUAVE_TOKENS.blue}`;
    return;
  }

  const primary = safeHexColor(config.primaryColor, NEON_SUAVE_TOKENS.pink);
  const secondary = safeHexColor(config.secondaryColor, primary);
  const thickness = Math.round(clampNumber(config.thickness, 2, 6, 3));
  const glow = Math.round(clampNumber(config.glowIntensity, 0, 24, 12));

  if (config.borderStyle === 'gradient') {
    ringEl.style.background = `linear-gradient(135deg, ${primary}, ${secondary})`;
    ringEl.style.padding = `${thickness}px`;
  } else if (config.borderStyle === 'solid') {
    ringEl.style.border = `${thickness}px solid ${primary}`;
  } else if (config.borderStyle === 'double') {
    ringEl.style.border = `${thickness}px double ${primary}`;
    ringEl.style.boxShadow = `inset 0 0 0 1px ${secondary}`;
  } else if (config.borderStyle === 'dashed') {
    ringEl.style.border = `${thickness}px dashed ${primary}`;
  } else if (config.borderStyle === 'glow') {
    ringEl.style.border = `${thickness}px solid ${primary}`;
    ringEl.style.boxShadow = `0 0 ${glow}px ${primary}8C`;
  } else {
    ringEl.style.border = `2px solid ${primary}`;
  }
}

function buildPartnerPinElement(
  partner: PartnerLocationDto,
  profile: PartnerAvatarProfile | null,
): HTMLDivElement {
  const root = document.createElement('div');
  root.style.position = 'relative';
  root.style.width = '52px';
  root.style.height = '52px';
  root.style.display = 'flex';
  root.style.alignItems = 'center';
  root.style.justifyContent = 'center';
  root.setAttribute('aria-label', partner.displayName);

  const ring = document.createElement('div');
  applyFrameStyles(ring, profile?.activeFrame ?? null, partner.sharingPaused);

  const inner = document.createElement('div');
  inner.style.width = '100%';
  inner.style.height = '100%';
  inner.style.borderRadius = '9999px';
  inner.style.overflow = 'hidden';
  inner.style.display = 'flex';
  inner.style.alignItems = 'center';
  inner.style.justifyContent = 'center';
  inner.style.backgroundColor = NEON_SUAVE_TOKENS.elevated;

  if (isSafeMediaUrl(profile?.avatarUrl)) {
    const img = document.createElement('img');
    img.src = profile.avatarUrl;
    img.alt = `Avatar de ${partner.displayName}`;
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'cover';
    img.style.display = 'block';
    inner.appendChild(img);
  } else {
    const initial = document.createElement('span');
    initial.textContent = getInitial(partner.displayName);
    initial.style.fontFamily = "'Space Grotesk', system-ui, sans-serif";
    initial.style.fontWeight = '600';
    initial.style.fontSize = '16px';
    initial.style.lineHeight = '1';
    initial.style.color = NEON_SUAVE_TOKENS.inkPrimary;
    inner.appendChild(initial);
  }

  ring.appendChild(inner);
  root.appendChild(ring);

  const overlayUrl = profile?.activeFrame?.overlayUrl;
  if (isSafeMediaUrl(overlayUrl)) {
    const overlayScale = resolveOverlayScale(
      profile?.activeFrame?.config?.overlayScale,
    );
    const overlayOffsetX = resolveOverlayOffset(
      profile?.activeFrame?.config?.overlayOffsetX,
    );
    const overlayOffsetY = resolveOverlayOffset(
      profile?.activeFrame?.config?.overlayOffsetY,
    );
    const overlayPx = Math.round(46 * overlayScale);
    const offsetXPx = Math.round((46 * overlayOffsetX) / 100);
    const offsetYPx = Math.round((46 * overlayOffsetY) / 100);
    const overlay = document.createElement('img');
    overlay.src = overlayUrl;
    overlay.alt = '';
    overlay.style.position = 'absolute';
    overlay.style.left = `calc(50% + ${offsetXPx}px)`;
    overlay.style.top = `calc(50% + ${offsetYPx}px)`;
    overlay.style.transform = 'translate(-50%, -50%)';
    overlay.style.width = `${overlayPx}px`;
    overlay.style.height = `${overlayPx}px`;
    overlay.style.maxWidth = 'none';
    overlay.style.maxHeight = 'none';
    overlay.style.objectFit = 'contain';
    overlay.style.pointerEvents = 'none';
    root.appendChild(overlay);
  }

  // Live presence indicator dot
  const dot = document.createElement('span');
  dot.style.position = 'absolute';
  dot.style.left = '2px';
  dot.style.bottom = '2px';
  dot.style.width = '12px';
  dot.style.height = '12px';
  dot.style.borderRadius = '9999px';
  dot.style.border = `2px solid ${NEON_SUAVE_TOKENS.canvas}`;
  dot.style.backgroundColor = partner.sharingPaused
    ? NEON_SUAVE_TOKENS.inkSecondary
    : partner.insidePlaceNames.length > 0
      ? NEON_SUAVE_TOKENS.green
      : NEON_SUAVE_TOKENS.blue;
  root.appendChild(dot);

  const badgeText = profile?.activeFrame?.config?.badgeText?.trim();
  if (badgeText) {
    const badge = document.createElement('span');
    badge.textContent = badgeText;
    badge.style.position = 'absolute';
    badge.style.right = '0';
    badge.style.bottom = '0';
    badge.style.padding = '1px 5px';
    badge.style.borderRadius = '9999px';
    badge.style.fontSize = '11px';
    badge.style.fontWeight = '600';
    badge.style.lineHeight = '1.15';
    badge.style.border = `1px solid ${NEON_SUAVE_TOKENS.canvas}`;
    badge.style.backgroundColor = safeHexColor(
      profile?.activeFrame?.config?.badgeBgColor,
      NEON_SUAVE_TOKENS.pink,
    );
    badge.style.color = safeHexColor(
      profile?.activeFrame?.config?.badgeTextColor,
      NEON_SUAVE_TOKENS.canvas,
    );
    root.appendChild(badge);
  }

  return root;
}

function buildPartnerPopupElement(
  partner: PartnerLocationDto,
  nowMs: number,
): HTMLDivElement {
  const box = document.createElement('div');
  box.style.display = 'flex';
  box.style.flexDirection = 'column';
  box.style.gap = '2px';
  box.style.minWidth = '150px';

  const title = document.createElement('strong');
  title.textContent = partner.displayName;
  title.style.fontSize = '14px';
  title.style.color = NEON_SUAVE_TOKENS.inkPrimary;
  box.appendChild(title);

  const status = document.createElement('span');
  status.textContent = formatPartnerStatusText(partner);
  status.style.fontSize = '12px';
  status.style.color =
    !partner.sharingPaused && partner.insidePlaceNames.length > 0
      ? NEON_SUAVE_TOKENS.greenText
      : NEON_SUAVE_TOKENS.inkSecondary;
  box.appendChild(status);

  const metaParts: string[] = [
    formatRelativeTimestamp(partner.recordedAt ?? partner.updatedAt, nowMs),
  ];
  if (partner.battery !== null) {
    metaParts.push(`${partner.battery}%`);
  }
  if (partner.accuracy !== null) {
    metaParts.push(`±${Math.round(partner.accuracy)} m`);
  }
  const meta = document.createElement('span');
  meta.textContent = metaParts.join(' · ');
  meta.style.fontSize = '12px';
  meta.style.color = NEON_SUAVE_TOKENS.inkSecondary;
  meta.style.fontVariantNumeric = 'tabular-nums';
  box.appendChild(meta);

  return box;
}

function buildPlaceTooltipElement(place: SavedPlaceDto): HTMLDivElement {
  const tip = document.createElement('div');
  tip.style.display = 'flex';
  tip.style.alignItems = 'center';
  tip.style.gap = '6px';
  tip.style.fontSize = '12px';
  tip.style.color = NEON_SUAVE_TOKENS.inkPrimary;

  const nameEl = document.createElement('strong');
  nameEl.textContent = place.name;
  tip.appendChild(nameEl);

  const radiusEl = document.createElement('span');
  radiusEl.textContent = `· ${place.radiusMeters} m`;
  radiusEl.style.color = NEON_SUAVE_TOKENS.inkSecondary;
  radiusEl.style.fontVariantNumeric = 'tabular-nums';
  tip.appendChild(radiusEl);

  return tip;
}

function collectBoundsPoints(
  partners: PartnerLocationDto[],
  places: SavedPlaceDto[],
): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  for (const p of partners) {
    if (p.lat !== null && p.lng !== null) {
      points.push([p.lat, p.lng]);
    }
  }
  for (const place of places) {
    points.push([place.lat, place.lng]);
  }
  return points;
}

function computeDistanceFromPartners(
  partners: PartnerLocationDto[],
): number | null {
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

function mergeOverviewPartners(
  current: PartnerLocationDto[],
  incoming: PartnerLocationDto[],
  partnerSeqs: Map<string, number>,
  baseEventSeq: number,
): PartnerLocationDto[] {
  const currentByUsername = new Map<string, PartnerLocationDto>();
  for (const item of current) {
    currentByUsername.set(item.username, item);
  }

  const seen = new Set<string>();
  const merged = incoming.map((partner) => {
    seen.add(partner.username);
    const updatedSeq = partnerSeqs.get(partner.username) ?? 0;
    if (updatedSeq > baseEventSeq) {
      return currentByUsername.get(partner.username) ?? partner;
    }
    return partner;
  });

  for (const item of current) {
    if (
      !seen.has(item.username) &&
      (partnerSeqs.get(item.username) ?? 0) > baseEventSeq
    ) {
      merged.push(item);
    }
  }

  return merged;
}

/* -------------------------------------------------------------------------- */
/* Component                                                                  */
/* -------------------------------------------------------------------------- */

export function MapaPage() {
  const { user } = useAuth();
  const { subscribe } = useRealtime();

  // Remote state
  const [partners, setPartners] = useState<PartnerLocationDto[]>([]);
  const [distanceMeters, setDistanceMeters] = useState<number | null>(null);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlaceDto[]>([]);
  const [maxSavedPlaces, setMaxSavedPlaces] = useState<number>(MAX_SAVED_PLACES);
  const [profiles, setProfiles] = useState<PartnerAvatarProfile[]>([]);

  // Lifecycle state
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [sharingBusy, setSharingBusy] = useState(false);

  // Relative clock tick
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Place CRUD state
  const [placeFormOpen, setPlaceFormOpen] = useState(false);
  const [editingPlaceId, setEditingPlaceId] = useState<string | null>(null);
  const [placeForm, setPlaceForm] = useState<PlaceFormState>(EMPTY_PLACE_FORM);
  const [savingPlace, setSavingPlace] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [downloadingOtrc, setDownloadingOtrc] = useState(false);
  const [otrcError, setOtrcError] = useState<string | null>(null);

  // Leaflet refs
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const placesLayerRef = useRef<L.LayerGroup | null>(null);
  const partnersLayerRef = useRef<L.LayerGroup | null>(null);
  const draftLayerRef = useRef<L.LayerGroup | null>(null);
  const hasFitInitialBoundsRef = useRef(false);
  const isPickingCoordsRef = useRef(false);
  const isMountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const resumeSeqRef = useRef(0);
  const locationEventSeqRef = useRef(0);
  const latestPartnerUpdateSeqRef = useRef<Map<string, number>>(new Map());
  const latestDistanceSeqRef = useRef(0);
  const partnersRef = useRef<PartnerLocationDto[]>([]);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updatePartners = useCallback(
    (updater: (prev: PartnerLocationDto[]) => PartnerLocationDto[]) => {
      const next = updater(partnersRef.current);
      partnersRef.current = next;
      setPartners(next);
      return next;
    },
    [],
  );

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const profileByUsername = useMemo(() => {
    const map = new Map<string, PartnerAvatarProfile>();
    for (const profile of profiles) {
      map.set(profile.username, profile);
    }
    return map;
  }, [profiles]);

  const myPartner = useMemo(() => {
    if (!user) {
      return null;
    }
    return partners.find((p) => p.username === user.username) ?? null;
  }, [partners, user]);

  const mySharingPaused = myPartner?.sharingPaused ?? false;
  const atPlaceLimit = savedPlaces.length >= maxSavedPlaces;
  const distanceLabel = formatDistance(distanceMeters);

  isPickingCoordsRef.current = placeFormOpen;

  const clearStatusTimer = useCallback(() => {
    if (statusTimerRef.current !== null) {
      clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
  }, []);

  const showStatus = useCallback(
    (message: string) => {
      clearStatusTimer();
      setStatusMessage(message);
      statusTimerRef.current = setTimeout(() => {
        setStatusMessage(null);
        statusTimerRef.current = null;
      }, 4500);
    },
    [clearStatusTimer],
  );

  useEffect(() => clearStatusTimer, [clearStatusTimer]);

  // Keep relative timestamps current
  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => clearInterval(interval);
  }, []);

  const loadData = useCallback(async () => {
    const requestSeq = ++loadSeqRef.current;
    resumeSeqRef.current += 1;
    const baseEventSeq = locationEventSeqRef.current;
    setLoading(true);
    setLoadError(null);
    setActionError(null);

    try {
      const [overview, avatarResult] = await Promise.all([
        apiFetch<LocationOverviewDto>('/api/location/overview'),
        apiFetch<{ profiles: PartnerAvatarProfile[] }>(
          '/api/avatars/profiles',
        ).catch(() => ({ profiles: [] as PartnerAvatarProfile[] })),
      ]);

      if (!isMountedRef.current || loadSeqRef.current !== requestSeq) {
        return;
      }
      updatePartners((prev) =>
        mergeOverviewPartners(
          prev,
          overview.partners,
          latestPartnerUpdateSeqRef.current,
          baseEventSeq,
        ),
      );
      if (latestDistanceSeqRef.current <= baseEventSeq) {
        setDistanceMeters(overview.distanceMeters);
      }
      setSavedPlaces(overview.savedPlaces);
      setMaxSavedPlaces(overview.maxSavedPlaces || MAX_SAVED_PLACES);
      setProfiles(avatarResult.profiles);
      setNowMs(Date.now());
    } catch (err) {
      if (!isMountedRef.current || loadSeqRef.current !== requestSeq) {
        return;
      }
      if (err instanceof ApiError) {
        setLoadError(err.message);
      } else {
        setLoadError(
          'Não foi possível carregar o mapa agora. Tente novamente.',
        );
      }
    } finally {
      if (isMountedRef.current && loadSeqRef.current === requestSeq) {
        setLoading(false);
      }
    }
  }, [updatePartners]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Live WebSocket updates
  useEffect(() => {
    return subscribe('location_update', (event) => {
      const eventSeq = ++locationEventSeqRef.current;
      latestPartnerUpdateSeqRef.current.set(event.partner.username, eventSeq);
      latestDistanceSeqRef.current = eventSeq;
      updatePartners((prev) => {
        const index = prev.findIndex(
          (item) =>
            item.userId === event.partner.userId ||
            item.username === event.partner.username,
        );
        if (index === -1) {
          return [...prev, event.partner];
        }
        const next = [...prev];
        next[index] = event.partner;
        return next;
      });
      setDistanceMeters(event.distanceMeters);
      setNowMs(Date.now());
    });
  }, [subscribe, updatePartners]);

  const mapReady = !loading && !loadError;

  // Initialize & tear down Leaflet map
  useEffect(() => {
    if (!mapReady || !mapContainerRef.current || mapRef.current) {
      return;
    }

    const map = L.map(mapContainerRef.current, {
      center: DEFAULT_MAP_CENTER,
      zoom: DEFAULT_MAP_ZOOM,
      zoomControl: true,
    });

    L.tileLayer(CARTO_DARK_TILE_URL, {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 20,
    }).addTo(map);

    const placesLayer = L.layerGroup().addTo(map);
    const partnersLayer = L.layerGroup().addTo(map);
    const draftLayer = L.layerGroup().addTo(map);

    const handleMapClick = (event: L.LeafletMouseEvent) => {
      if (!isPickingCoordsRef.current) {
        return;
      }
      setPlaceForm((prev) => ({
        ...prev,
        lat: formatCoordinate(event.latlng.lat),
        lng: formatCoordinate(event.latlng.lng),
      }));
      setPlaceError(null);
    };

    map.on('click', handleMapClick);

    mapRef.current = map;
    placesLayerRef.current = placesLayer;
    partnersLayerRef.current = partnersLayer;
    draftLayerRef.current = draftLayer;
    hasFitInitialBoundsRef.current = false;

    return () => {
      map.off('click', handleMapClick);
      map.remove();
      mapRef.current = null;
      placesLayerRef.current = null;
      partnersLayerRef.current = null;
      draftLayerRef.current = null;
      hasFitInitialBoundsRef.current = false;
    };
  }, [mapReady]);

  // Fit bounds once after initial data load
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || hasFitInitialBoundsRef.current) {
      return;
    }
    const points = collectBoundsPoints(partners, savedPlaces);
    if (points.length === 1 && points[0]) {
      map.setView(points[0], 15);
      hasFitInitialBoundsRef.current = true;
    } else if (points.length > 1) {
      const bounds = L.latLngBounds(points);
      if (bounds.isValid()) {
        map.fitBounds(bounds.pad(0.25), { maxZoom: 15 });
      }
      hasFitInitialBoundsRef.current = true;
    }
  }, [mapReady, partners, savedPlaces]);

  // Render saved places geofence circles
  useEffect(() => {
    const placesLayer = placesLayerRef.current;
    if (!placesLayer) {
      return;
    }
    placesLayer.clearLayers();

    for (const place of savedPlaces) {
      const colorCfg = PLACE_COLORS[place.color] ?? PLACE_COLORS.pink;
      const circle = L.circle([place.lat, place.lng], {
        radius: place.radiusMeters,
        color: colorCfg.hex,
        weight: 2,
        opacity: 0.85,
        fillColor: colorCfg.hex,
        fillOpacity: 0.14,
      });
      circle.bindTooltip(buildPlaceTooltipElement(place), {
        direction: 'top',
        sticky: true,
        className: 'nos-leaflet-tooltip',
      });
      circle.addTo(placesLayer);
    }
  }, [mapReady, savedPlaces]);

  // Render partner framed-avatar pins
  useEffect(() => {
    const partnersLayer = partnersLayerRef.current;
    if (!partnersLayer) {
      return;
    }
    partnersLayer.clearLayers();

    for (const partner of partners) {
      if (partner.lat === null || partner.lng === null) {
        continue;
      }
      const profile = profileByUsername.get(partner.username) ?? null;
      const pinEl = buildPartnerPinElement(partner, profile);
      const icon = L.divIcon({
        html: pinEl,
        className: 'nos-partner-pin',
        iconSize: [52, 52],
        iconAnchor: [26, 26],
        popupAnchor: [0, -24],
      });
      const marker = L.marker([partner.lat, partner.lng], {
        icon,
        title: partner.displayName,
      });
      marker.bindPopup(() => buildPartnerPopupElement(partner, Date.now()), {
        className: 'nos-leaflet-popup',
      });
      marker.addTo(partnersLayer);
    }
  }, [mapReady, partners, profileByUsername]);

  // Render draft preview circle when creating/editing a saved place
  useEffect(() => {
    const draftLayer = draftLayerRef.current;
    if (!draftLayer) {
      return;
    }
    draftLayer.clearLayers();

    if (!placeFormOpen) {
      return;
    }

    const lat = Number(placeForm.lat);
    const lng = Number(placeForm.lng);
    if (
      placeForm.lat.trim() === '' ||
      placeForm.lng.trim() === '' ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return;
    }

    const colorCfg = PLACE_COLORS[placeForm.color] ?? PLACE_COLORS.pink;
    L.circle([lat, lng], {
      radius: placeForm.radiusMeters,
      color: colorCfg.hex,
      weight: 2,
      dashArray: '6 6',
      opacity: 0.9,
      fillColor: colorCfg.hex,
      fillOpacity: 0.1,
    }).addTo(draftLayer);
  }, [
    mapReady,
    placeFormOpen,
    placeForm.lat,
    placeForm.lng,
    placeForm.radiusMeters,
    placeForm.color,
  ]);

  /* ------------------------------------------------------------------------ */
  /* Handlers                                                                 */
  /* ------------------------------------------------------------------------ */

  function handleFitAll() {
    const map = mapRef.current;
    if (!map) {
      return;
    }
    const points = collectBoundsPoints(partners, savedPlaces);
    if (points.length === 1 && points[0]) {
      map.setView(points[0], 15);
    } else if (points.length > 1) {
      const bounds = L.latLngBounds(points);
      if (bounds.isValid()) {
        map.fitBounds(bounds.pad(0.25), { maxZoom: 15 });
      }
    } else {
      map.setView(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM);
    }
  }

  function handleFocusPlace(place: SavedPlaceDto) {
    mapRef.current?.setView([place.lat, place.lng], 16);
  }

  async function handleRequestRefresh() {
    setActionError(null);
    setRefreshBusy(true);
    try {
      await apiFetch<{ ok: true }>('/api/location/request-refresh', {
        method: 'POST',
      });
      showStatus('Pedido de atualização enviado para o aparelho.');
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível pedir atualização agora.',
      );
    } finally {
      setRefreshBusy(false);
    }
  }

  async function handleToggleSharing() {
    setActionError(null);
    const nextPaused = !mySharingPaused;
    setSharingBusy(true);
    try {
      const result = await apiFetch<{ sharingPaused: boolean }>(
        '/api/location/sharing',
        {
          method: 'PATCH',
          body: JSON.stringify({ sharingPaused: nextPaused }),
        },
      );
      if (!isMountedRef.current) {
        return;
      }
      const baseEventSeq = ++locationEventSeqRef.current;
      const myResumeSeq = ++resumeSeqRef.current;
      if (user) {
        latestPartnerUpdateSeqRef.current.set(user.username, baseEventSeq);
      }
      if (result.sharingPaused) {
        latestDistanceSeqRef.current = baseEventSeq;
        if (user) {
          updatePartners((prev) =>
            prev.map((item) =>
              item.username === user.username
                ? {
                    ...item,
                    lat: null,
                    lng: null,
                    accuracy: null,
                    battery: null,
                    sharingPaused: true,
                    insidePlaceIds: [],
                    insidePlaceNames: [],
                  }
                : item,
            ),
          );
        }
        setDistanceMeters(null);
        showStatus('Compartilhamento de localização pausado.');
      } else {
        if (user) {
          updatePartners((prev) =>
            prev.map((item) =>
              item.username === user.username
                ? { ...item, sharingPaused: false }
                : item,
            ),
          );
        }
        showStatus('Compartilhamento de localização retomado.');
        try {
          const overview = await apiFetch<LocationOverviewDto>(
            '/api/location/overview',
          );
          if (isMountedRef.current && resumeSeqRef.current === myResumeSeq) {
            const mergedPartners = updatePartners((prev) =>
              mergeOverviewPartners(
                prev,
                overview.partners,
                latestPartnerUpdateSeqRef.current,
                baseEventSeq,
              ),
            );
            const fallbackDistance =
              computeDistanceFromPartners(mergedPartners);
            setDistanceMeters((prev) =>
              latestDistanceSeqRef.current <= baseEventSeq
                ? fallbackDistance
                : fallbackDistance === null
                  ? null
                  : (prev ?? fallbackDistance),
            );
            setSavedPlaces(overview.savedPlaces);
            setMaxSavedPlaces(overview.maxSavedPlaces || MAX_SAVED_PLACES);
            setNowMs(Date.now());
          }
        } catch {
          if (isMountedRef.current && resumeSeqRef.current === myResumeSeq) {
            setActionError(
              'Compartilhamento retomado, mas não foi possível atualizar as coordenadas agora.',
            );
          }
        }
      }
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar o compartilhamento agora.',
      );
    } finally {
      setSharingBusy(false);
    }
  }

  function openCreatePlaceForm() {
    if (atPlaceLimit) {
      return;
    }
    setEditingPlaceId(null);
    setPlaceForm(EMPTY_PLACE_FORM);
    setPlaceError(null);
    setConfirmDeleteId(null);
    setPlaceFormOpen(true);
  }

  function openEditPlaceForm(place: SavedPlaceDto) {
    setEditingPlaceId(place.id);
    setPlaceForm({
      name: place.name,
      lat: formatCoordinate(place.lat),
      lng: formatCoordinate(place.lng),
      radiusMeters: place.radiusMeters,
      notifyEnter: place.notifyEnter,
      notifyExit: place.notifyExit,
      color: place.color,
    });
    setPlaceError(null);
    setConfirmDeleteId(null);
    setPlaceFormOpen(true);
  }

  function closePlaceForm() {
    setPlaceFormOpen(false);
    setEditingPlaceId(null);
    setPlaceForm(EMPTY_PLACE_FORM);
    setPlaceError(null);
  }

  async function handleSavePlace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPlaceError(null);

    const trimmedName = placeForm.name.trim();
    const lat = Number(placeForm.lat);
    const lng = Number(placeForm.lng);
    const radiusMeters = Math.round(Number(placeForm.radiusMeters));

    if (!trimmedName || trimmedName.length > 80) {
      setPlaceError('Informe um nome entre 1 e 80 caracteres.');
      return;
    }
    if (
      placeForm.lat.trim() === '' ||
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90
    ) {
      setPlaceError('Latitude inválida (use um valor entre -90 e 90).');
      return;
    }
    if (
      placeForm.lng.trim() === '' ||
      !Number.isFinite(lng) ||
      lng < -180 ||
      lng > 180
    ) {
      setPlaceError('Longitude inválida (use um valor entre -180 e 180).');
      return;
    }
    if (
      !Number.isFinite(radiusMeters) ||
      radiusMeters < 50 ||
      radiusMeters > 2000
    ) {
      setPlaceError('O raio deve estar entre 50 m e 2000 m.');
      return;
    }

    const payload = {
      name: trimmedName,
      lat,
      lng,
      radiusMeters,
      notifyEnter: placeForm.notifyEnter,
      notifyExit: placeForm.notifyExit,
      color: placeForm.color,
    };

    setSavingPlace(true);
    try {
      if (editingPlaceId) {
        const updated = await apiFetch<SavedPlaceDto>(
          `/api/location/places/${editingPlaceId}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          },
        );
        const previousPlace = savedPlaces.find((p) => p.id === editingPlaceId);
        setSavedPlaces((prev) =>
          prev.map((item) => (item.id === editingPlaceId ? updated : item)),
        );
        if (previousPlace && previousPlace.name !== updated.name) {
          updatePartners((prev) =>
            prev.map((partner) => {
              const idIdx = partner.insidePlaceIds.indexOf(updated.id);
              if (idIdx === -1) {
                return partner;
              }
              const nextNames = [...partner.insidePlaceNames];
              if (idIdx < nextNames.length) {
                nextNames[idIdx] = updated.name;
              }
              return { ...partner, insidePlaceNames: nextNames };
            }),
          );
        }
        closePlaceForm();
        showStatus(`Local "${updated.name}" atualizado.`);
      } else {
        const created = await apiFetch<SavedPlaceDto>('/api/location/places', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSavedPlaces((prev) =>
          prev.some((item) => item.id === created.id)
            ? prev
            : [...prev, created],
        );
        closePlaceForm();
        showStatus(`Local "${created.name}" adicionado.`);
      }
    } catch (err) {
      setPlaceError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar o local agora.',
      );
    } finally {
      setSavingPlace(false);
    }
  }

  async function handleConfirmDeletePlace(place: SavedPlaceDto) {
    setActionError(null);
    setDeletingId(place.id);
    try {
      await apiFetch<{ ok: true }>(`/api/location/places/${place.id}`, {
        method: 'DELETE',
      });
      setSavedPlaces((prev) => prev.filter((item) => item.id !== place.id));
      updatePartners((prev) =>
        prev.map((partner) => {
          const idx = partner.insidePlaceIds.indexOf(place.id);
          if (idx === -1) {
            return partner;
          }
          return {
            ...partner,
            insidePlaceIds: partner.insidePlaceIds.filter(
              (id) => id !== place.id,
            ),
            insidePlaceNames: partner.insidePlaceNames.filter(
              (_, i) => i !== idx,
            ),
          };
        }),
      );
      if (editingPlaceId === place.id) {
        closePlaceForm();
      }
      setConfirmDeleteId(null);
      showStatus(`Local "${place.name}" excluído.`);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir o local agora.',
      );
    } finally {
      setDeletingId(null);
    }
  }

  const otrcFilename = `nos-${user?.username ?? 'usuario'}.otrc`;

  async function handleDownloadOtrc() {
    setOtrcError(null);
    setDownloadingOtrc(true);
    try {
      const response = await fetch('/api/location/owntracks-config', {
        credentials: 'include',
      });
      if (!response.ok) {
        let message =
          'Não foi possível baixar o arquivo de configuração agora.';
        const body = (await response.json().catch(() => null)) as {
          error?: unknown;
        } | null;
        if (body && typeof body.error === 'string' && body.error.trim()) {
          message = body.error.trim();
        }
        if (isMountedRef.current) {
          setOtrcError(message);
        }
        return;
      }

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = otrcFilename;
      link.style.display = 'none';
      document.body.appendChild(link);
      try {
        link.click();
      } finally {
        link.remove();
        // Defer revocation so iOS Safari / WebKit finishes reading the blob URL asynchronously.
        window.setTimeout(() => {
          URL.revokeObjectURL(objectUrl);
        }, 10_000);
      }
    } catch {
      if (isMountedRef.current) {
        setOtrcError(
          'Não foi possível baixar o arquivo de configuração agora. Verifique sua conexão.',
        );
      }
    } finally {
      if (isMountedRef.current) {
        setDownloadingOtrc(false);
      }
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
          Mapa
        </h1>
        <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
          Localização ao vivo via OwnTracks, lugares salvos e alertas de chegada
          e saída.
        </p>
      </header>

      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2.5 rounded-[12px] border border-[rgba(52,211,153,0.3)] bg-[var(--nos-green-soft)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--nos-green-text)]"
        >
          <CheckCircle2 size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      ) : null}

      {loading ? (
        <div
          role="status"
          aria-live="polite"
          className="nos-card flex min-h-[220px] items-center justify-center p-6 text-[14px] text-[var(--nos-ink-secondary)]"
        >
          Carregando mapa e locais salvos...
        </div>
      ) : loadError ? (
        <section
          aria-label="Erro ao carregar mapa"
          className="nos-card flex flex-col items-start gap-4 p-5"
        >
          <div
            role="alert"
            className="flex w-full items-start gap-2.5 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-3 text-[14px] leading-[1.45] text-[var(--nos-ink-primary)]"
          >
            <AlertCircle
              size={18}
              strokeWidth={1.75}
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
            />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              void loadData();
            }}
            className="nos-btn-secondary"
          >
            <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>Tentar novamente</span>
          </button>
        </section>
      ) : (
        <>
          {actionError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-3 text-[14px] leading-[1.45] text-[var(--nos-ink-primary)]"
            >
              <AlertCircle
                size={18}
                strokeWidth={1.75}
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
              />
              <span>{actionError}</span>
            </div>
          ) : null}

          {/* Dark OLED Leaflet Map */}
          <section
            aria-label="Mapa ao vivo do casal"
            className="nos-card overflow-hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--nos-border-subtle)] px-4 py-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]">
                  <Navigation size={16} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <div>
                  <p className="m-0 text-[12px] font-medium leading-tight text-[var(--nos-ink-secondary)]">
                    Distância entre vocês
                  </p>
                  <p className="tabular-nums-nos font-display m-0 text-[18px] font-semibold leading-tight text-[var(--nos-blue-text)]">
                    {distanceLabel ?? 'Indisponível'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleFitAll}
                  className="nos-btn-secondary min-h-[44px] px-3 py-2 text-[13px]"
                >
                  <Crosshair size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span>Centralizar</span>
                </button>
              </div>
            </div>

            <div className="nos-map-shell relative isolate z-0">
              <div
                ref={mapContainerRef}
                data-testid="leaflet-map-container"
                style={{ backgroundColor: NEON_SUAVE_TOKENS.canvas }}
                className="h-[360px] w-full sm:h-[420px]"
              />
              {placeFormOpen ? (
                <div className="pointer-events-none absolute inset-x-3 bottom-3 z-[400] flex justify-center">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(56,189,248,0.35)] bg-[rgba(16,16,21,0.92)] px-3 py-1.5 text-[12px] font-medium text-[var(--nos-blue-text)]">
                    <MapPin size={14} strokeWidth={1.75} aria-hidden="true" />
                    Toque no mapa para preencher as coordenadas
                  </span>
                </div>
              ) : null}
            </div>
          </section>

          {/* Partner Status Cards & Controls */}
          <section
            aria-label="Status de localização"
            className="flex flex-col gap-3"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {partners.map((partner) => {
                const profile = profileByUsername.get(partner.username) ?? null;
                const statusText = formatPartnerStatusText(partner);
                const isInsidePlace =
                  !partner.sharingPaused && partner.insidePlaceNames.length > 0;
                const relativeTime = formatRelativeTimestamp(
                  partner.recordedAt ?? partner.updatedAt,
                  nowMs,
                );
                const BatteryIcon =
                  partner.battery !== null && partner.battery <= 20
                    ? BatteryLow
                    : Battery;

                return (
                  <article
                    key={partner.userId}
                    aria-label={`Status de ${partner.displayName}`}
                    className="nos-card flex flex-col gap-3 p-4"
                  >
                    <div className="flex items-center gap-3">
                      <FramedAvatar
                        displayName={partner.displayName}
                        avatarUrl={profile?.avatarUrl ?? null}
                        frame={profile?.activeFrame ?? null}
                        size={48}
                      />
                      <div className="min-w-0 flex-1">
                        <h2 className="font-display m-0 truncate text-[17px] font-semibold leading-tight text-[var(--nos-ink-primary)]">
                          {partner.displayName}
                        </h2>
                        <p className="m-0 mt-0.5 truncate text-[12px] text-[var(--nos-ink-secondary)]">
                          @{partner.username}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isInsidePlace ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--nos-green-soft)] px-2.5 py-1 text-[12px] font-medium text-[var(--nos-green-text)]">
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 rounded-full bg-[var(--nos-green)]"
                          />
                          {statusText}
                        </span>
                      ) : partner.sharingPaused ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] px-2.5 py-1 text-[12px] font-medium text-[var(--nos-ink-secondary)]">
                          <EyeOff size={13} strokeWidth={1.75} aria-hidden="true" />
                          {statusText}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--nos-blue-soft)] px-2.5 py-1 text-[12px] font-medium text-[var(--nos-blue-text)]">
                          <MapPin size={13} strokeWidth={1.75} aria-hidden="true" />
                          {statusText}
                        </span>
                      )}
                    </div>

                    <div className="tabular-nums-nos flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--nos-ink-secondary)]">
                      <span>{relativeTime}</span>
                      {partner.battery !== null ? (
                        <span className="inline-flex items-center gap-1">
                          <BatteryIcon
                            size={14}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          {partner.battery}%
                        </span>
                      ) : null}
                      {partner.accuracy !== null ? (
                        <span>±{Math.round(partner.accuracy)} m</span>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  void handleRequestRefresh();
                }}
                disabled={refreshBusy}
                className="nos-btn-primary"
              >
                <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {refreshBusy ? 'Enviando pedido...' : 'Pedir atualização'}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={mySharingPaused}
                onClick={() => {
                  void handleToggleSharing();
                }}
                disabled={sharingBusy}
                className="nos-btn-secondary"
              >
                {mySharingPaused ? (
                  <>
                    <Eye size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>
                      {sharingBusy ? 'Salvando...' : 'Retomar compartilhamento'}
                    </span>
                  </>
                ) : (
                  <>
                    <EyeOff size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>
                      {sharingBusy ? 'Salvando...' : 'Pausar compartilhamento'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Saved Places Manager (X / 20) */}
          <section
            aria-label="Locais salvos"
            className="nos-card flex flex-col gap-4 p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="font-display m-0 text-[20px] font-semibold leading-tight text-[var(--nos-ink-primary)]">
                    Locais salvos
                  </h2>
                  <span className="tabular-nums-nos rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--nos-blue-text)]">
                    {savedPlaces.length} / {maxSavedPlaces}
                  </span>
                </div>
                <p className="m-0 mt-1 text-[13px] text-[var(--nos-ink-secondary)]">
                  Regiões sincronizadas com as cercas nativas do iPhone e do
                  Galaxy.
                </p>
              </div>

              <button
                type="button"
                onClick={openCreatePlaceForm}
                disabled={atPlaceLimit}
                className="nos-btn-primary"
              >
                <Plus size={16} strokeWidth={2} aria-hidden="true" />
                <span>Adicionar local</span>
              </button>
            </div>

            {atPlaceLimit ? (
              <p className="m-0 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] text-[var(--nos-ink-secondary)]">
                Limite de 20 locais atingido (máximo suportado pelo iOS
                CoreLocation).
              </p>
            ) : null}

            {placeFormOpen ? (
              <form
                onSubmit={(event) => {
                  void handleSavePlace(event);
                }}
                className="flex flex-col gap-4 rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display m-0 text-[16px] font-semibold text-[var(--nos-ink-primary)]">
                    {editingPlaceId ? 'Editar local' : 'Novo local salvo'}
                  </h3>
                  <button
                    type="button"
                    aria-label="Fechar formulário"
                    onClick={closePlaceForm}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)]"
                  >
                    <X size={18} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>

                {placeError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3 py-2.5 text-[13px] text-[var(--nos-ink-primary)]"
                  >
                    <AlertCircle
                      size={16}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="mt-0.5 shrink-0"
                    />
                    <span>{placeError}</span>
                  </div>
                ) : null}

                <label className="flex flex-col gap-1.5 text-[13px] font-medium text-[var(--nos-ink-secondary)]">
                  <span>Nome do local</span>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={placeForm.name}
                    onChange={(event) =>
                      setPlaceForm((prev) => ({
                        ...prev,
                        name: event.target.value,
                      }))
                    }
                    placeholder="Ex.: Casa, Trabalho, Academia"
                    className="nos-input"
                  />
                </label>

                <div className="flex flex-col gap-2">
                  <span className="text-[13px] font-medium text-[var(--nos-ink-secondary)]">
                    Cor
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Cor do local"
                    className="flex flex-wrap gap-2"
                  >
                    {PLACE_COLOR_OPTIONS.map((colorKey) => {
                      const cfg = PLACE_COLORS[colorKey];
                      const selected = placeForm.color === colorKey;
                      return (
                        <button
                          key={colorKey}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() =>
                            setPlaceForm((prev) => ({
                              ...prev,
                              color: colorKey,
                            }))
                          }
                          className={[
                            'inline-flex min-h-[44px] items-center gap-2 rounded-[12px] border px-3.5 text-[13px] font-medium transition-colors',
                            selected
                              ? `border-[var(--nos-ink-primary)] ${cfg.softBg} ${cfg.textClass}`
                              : 'border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
                          ].join(' ')}
                        >
                          <span
                            aria-hidden="true"
                            style={{ backgroundColor: cfg.hex }}
                            className="h-3 w-3 rounded-full"
                          />
                          {cfg.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-[13px] font-medium text-[var(--nos-ink-secondary)]">
                    <span>Latitude</span>
                    <input
                      type="number"
                      step="any"
                      required
                      value={placeForm.lat}
                      onChange={(event) =>
                        setPlaceForm((prev) => ({
                          ...prev,
                          lat: event.target.value,
                        }))
                      }
                      placeholder="-23.550500"
                      className="nos-input tabular-nums-nos"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5 text-[13px] font-medium text-[var(--nos-ink-secondary)]">
                    <span>Longitude</span>
                    <input
                      type="number"
                      step="any"
                      required
                      value={placeForm.lng}
                      onChange={(event) =>
                        setPlaceForm((prev) => ({
                          ...prev,
                          lng: event.target.value,
                        }))
                      }
                      placeholder="-46.633300"
                      className="nos-input tabular-nums-nos"
                    />
                  </label>
                </div>

                <p className="m-0 text-[12px] text-[var(--nos-blue-text)]">
                  Toque no mapa acima para preencher latitude e longitude
                  automaticamente.
                </p>

                <label className="flex flex-col gap-2 text-[13px] font-medium text-[var(--nos-ink-secondary)]">
                  <span className="flex items-center justify-between gap-2">
                    <span>Raio (metros)</span>
                    <span className="tabular-nums-nos font-semibold text-[var(--nos-ink-primary)]">
                      {placeForm.radiusMeters} m
                    </span>
                  </span>
                  <input
                    type="range"
                    min={50}
                    max={2000}
                    step={10}
                    value={placeForm.radiusMeters}
                    onChange={(event) =>
                      setPlaceForm((prev) => ({
                        ...prev,
                        radiusMeters: Number(event.target.value),
                      }))
                    }
                    className="h-11 w-full accent-[#FF4D94]"
                  />
                </label>

                <div className="flex flex-col gap-1 sm:flex-row sm:gap-4">
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14px] text-[var(--nos-ink-primary)]">
                    <input
                      type="checkbox"
                      checked={placeForm.notifyEnter}
                      onChange={(event) =>
                        setPlaceForm((prev) => ({
                          ...prev,
                          notifyEnter: event.target.checked,
                        }))
                      }
                      className="h-5 w-5 accent-[#34D399]"
                    />
                    <span>Avisar ao chegar</span>
                  </label>

                  <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14px] text-[var(--nos-ink-primary)]">
                    <input
                      type="checkbox"
                      checked={placeForm.notifyExit}
                      onChange={(event) =>
                        setPlaceForm((prev) => ({
                          ...prev,
                          notifyExit: event.target.checked,
                        }))
                      }
                      className="h-5 w-5 accent-[#38BDF8]"
                    />
                    <span>Avisar ao sair</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={savingPlace}
                    className="nos-btn-primary"
                  >
                    {savingPlace
                      ? 'Salvando...'
                      : editingPlaceId
                        ? 'Salvar alterações'
                        : 'Salvar local'}
                  </button>
                  <button
                    type="button"
                    onClick={closePlaceForm}
                    disabled={savingPlace}
                    className="nos-btn-secondary"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            ) : null}

            {savedPlaces.length === 0 ? (
              <div className="rounded-[14px] border border-dashed border-[var(--nos-border-subtle)] px-4 py-6 text-center">
                <p className="m-0 text-[15px] font-medium text-[var(--nos-ink-primary)]">
                  Nenhum local salvo ainda
                </p>
                <p className="m-0 mt-1 text-[13px] text-[var(--nos-ink-secondary)]">
                  Adicione Casa, Trabalho ou outros lugares favoritos para
                  receber avisos de chegada e saída.
                </p>
              </div>
            ) : (
              <ul className="m-0 list-none divide-y divide-[var(--nos-border-subtle)] p-0">
                {savedPlaces.map((place) => {
                  const cfg = PLACE_COLORS[place.color] ?? PLACE_COLORS.pink;
                  const confirming = confirmDeleteId === place.id;
                  const isDeleting = deletingId === place.id;

                  return (
                    <li
                      key={place.id}
                      className="flex flex-col gap-3 py-3.5 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <span
                          aria-hidden="true"
                          style={{ backgroundColor: cfg.hex }}
                          className="mt-1.5 h-3 w-3 shrink-0 rounded-full"
                        />
                        <div className="min-w-0">
                          <p className="m-0 truncate text-[15px] font-semibold text-[var(--nos-ink-primary)]">
                            {place.name}
                          </p>
                          <p className="tabular-nums-nos m-0 mt-0.5 text-[12px] text-[var(--nos-ink-secondary)]">
                            {place.radiusMeters} m · {formatCoordinate(place.lat)}
                            , {formatCoordinate(place.lng)}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                place.notifyEnter
                                  ? 'bg-[var(--nos-green-soft)] text-[var(--nos-green-text)]'
                                  : 'border border-[var(--nos-border-subtle)] text-[var(--nos-ink-secondary)]'
                              }`}
                            >
                              {place.notifyEnter ? (
                                <Bell size={11} aria-hidden="true" />
                              ) : (
                                <BellOff size={11} aria-hidden="true" />
                              )}
                              Chegada
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                place.notifyExit
                                  ? 'bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]'
                                  : 'border border-[var(--nos-border-subtle)] text-[var(--nos-ink-secondary)]'
                              }`}
                            >
                              {place.notifyExit ? (
                                <Bell size={11} aria-hidden="true" />
                              ) : (
                                <BellOff size={11} aria-hidden="true" />
                              )}
                              Saída
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                        {confirming ? (
                          <>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => {
                                void handleConfirmDeletePlace(place);
                              }}
                              className="nos-btn-primary min-h-[44px] px-3.5 text-[13px]"
                            >
                              {isDeleting ? 'Excluindo...' : 'Confirmar'}
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteId(null)}
                              className="nos-btn-secondary min-h-[44px] px-3.5 text-[13px]"
                            >
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              aria-label={`Centralizar em ${place.name}`}
                              onClick={() => handleFocusPlace(place)}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-blue-text)] hover:border-[rgba(255,255,255,0.2)]"
                            >
                              <Crosshair
                                size={16}
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            </button>
                            <button
                              type="button"
                              aria-label={`Editar ${place.name}`}
                              onClick={() => openEditPlaceForm(place)}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-primary)] hover:border-[rgba(255,255,255,0.2)]"
                            >
                              <Edit3
                                size={16}
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            </button>
                            <button
                              type="button"
                              aria-label={`Excluir ${place.name}`}
                              onClick={() => setConfirmDeleteId(place.id)}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-secondary)] hover:border-[rgba(255,255,255,0.2)] hover:text-[var(--nos-ink-primary)]"
                            >
                              <Trash2
                                size={16}
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* OwnTracks Setup Guide & .otrc Download */}
          <section
            aria-label="Configurar OwnTracks"
            className="nos-card flex flex-col gap-4 p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]">
                  <Smartphone size={20} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-display m-0 text-[20px] font-semibold leading-tight text-[var(--nos-ink-primary)]">
                    Configurar OwnTracks
                  </h2>
                  <p className="m-0 mt-1 text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
                    Baixe o arquivo de configuração pronto com o seu token e
                    importe no aplicativo para ativar o envio em segundo plano.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={downloadingOtrc}
                onClick={() => {
                  void handleDownloadOtrc();
                }}
                className="nos-btn-secondary w-full sm:w-auto"
              >
                <Download size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {downloadingOtrc
                    ? 'Baixando...'
                    : 'Baixar configuração (.otrc)'}
                </span>
              </button>
            </div>

            {otrcError ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-3 text-[13px] leading-[1.45] text-[var(--nos-ink-primary)]"
              >
                <AlertCircle
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
                />
                <span>{otrcError}</span>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-4">
                <h3 className="font-display m-0 text-[15px] font-semibold text-[var(--nos-ink-primary)]">
                  iPhone 17 Pro (App Store)
                </h3>
                <ol className="m-0 mt-2.5 flex list-decimal flex-col gap-1.5 pl-4 text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
                  <li>Instale o OwnTracks na App Store.</li>
                  <li>
                    Baixe o arquivo{' '}
                    <span className="text-[var(--nos-ink-primary)]">
                      {otrcFilename}
                    </span>{' '}
                    pelo Safari e abra no OwnTracks.
                  </li>
                  <li>
                    Em Ajustes → OwnTracks → Localização, marque{' '}
                    <span className="text-[var(--nos-ink-primary)]">Sempre</span>{' '}
                    e ative{' '}
                    <span className="text-[var(--nos-ink-primary)]">
                      Precisão Exata
                    </span>
                    .
                  </li>
                  <li>
                    Mantenha a{' '}
                    <span className="text-[var(--nos-ink-primary)]">
                      Atualização em Segundo Plano
                    </span>{' '}
                    ativa.
                  </li>
                </ol>
              </div>

              <div className="rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-4">
                <h3 className="font-display m-0 text-[15px] font-semibold text-[var(--nos-ink-primary)]">
                  Samsung Galaxy S (Google Play)
                </h3>
                <ol className="m-0 mt-2.5 flex list-decimal flex-col gap-1.5 pl-4 text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
                  <li>Instale o OwnTracks na Google Play.</li>
                  <li>
                    Em Configurações → Aplicativos → OwnTracks →{' '}
                    <span className="text-[var(--nos-ink-primary)]">
                      Bateria: Sem restrições
                    </span>
                    .
                  </li>
                  <li>
                    Conceda permissão de localização{' '}
                    <span className="text-[var(--nos-ink-primary)]">
                      Permitir o tempo todo
                    </span>{' '}
                    e localização precisa.
                  </li>
                  <li>
                    No OwnTracks, vá em Preferências → Importar e selecione{' '}
                    <span className="text-[var(--nos-ink-primary)]">
                      {otrcFilename}
                    </span>
                    .
                  </li>
                </ol>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
