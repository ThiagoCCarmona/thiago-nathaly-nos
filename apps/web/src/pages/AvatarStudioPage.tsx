import {
  NEON_SUAVE_TOKENS,
  type AvatarFrameDto,
  type CoupleUsername,
  type FrameBorderStyle,
  type PartnerAvatarProfile,
} from '@nos/shared';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ImagePlus,
  Pencil,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Link } from 'react-router-dom';
import {
  DEFAULT_OVERLAY_OFFSET,
  DEFAULT_OVERLAY_SCALE,
  FramedAvatar,
  MAX_OVERLAY_OFFSET,
  MAX_OVERLAY_SCALE,
  MIN_OVERLAY_OFFSET,
  MIN_OVERLAY_SCALE,
  resolveOverlayOffset,
  resolveOverlayScale,
} from '../components/FramedAvatar';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch, apiUploadImage } from '../lib/api';
import {
  MAX_AVATAR_ZOOM,
  MIN_AVATAR_ZOOM,
  computeSquareCropRect,
  cropImageToSquareBlob,
} from '../lib/media';

interface FrameDraftState {
  name: string;
  borderStyle: FrameBorderStyle;
  primaryColor: string;
  secondaryColor: string;
  thickness: number;
  glowIntensity: number;
  badgeText: string;
  badgeBgColor: string;
  badgeTextColor: string;
  overlayMediaId: string | null;
  overlayUrl: string | null;
  overlayScale: number;
  overlayOffsetX: number;
  overlayOffsetY: number;
}

const DEFAULT_DRAFT: FrameDraftState = {
  name: '',
  borderStyle: 'glow',
  primaryColor: NEON_SUAVE_TOKENS.pink,
  secondaryColor: NEON_SUAVE_TOKENS.blue,
  thickness: 3,
  glowIntensity: 12,
  badgeText: '',
  badgeBgColor: NEON_SUAVE_TOKENS.pink,
  badgeTextColor: NEON_SUAVE_TOKENS.canvas,
  overlayMediaId: null,
  overlayUrl: null,
  overlayScale: DEFAULT_OVERLAY_SCALE,
  overlayOffsetX: DEFAULT_OVERLAY_OFFSET,
  overlayOffsetY: DEFAULT_OVERLAY_OFFSET,
};

const OVERLAY_POSITION_PRESETS: readonly {
  label: string;
  x: number;
  y: number;
}[] = [
  { label: 'Centro', x: 0, y: 0 },
  { label: 'Topo', x: 0, y: -42 },
  { label: 'Base', x: 0, y: 42 },
  { label: 'Inf. direita', x: 36, y: 36 },
  { label: 'Inf. esquerda', x: -36, y: 36 },
  { label: 'Sup. direita', x: 36, y: -36 },
  { label: 'Sup. esquerda', x: -36, y: -36 },
];

function formatSignedPct(value: number): string {
  const rounded = Math.round(value);
  return rounded > 0 ? `+${rounded}%` : `${rounded}%`;
}

const BORDER_STYLE_OPTIONS: readonly { value: FrameBorderStyle; label: string }[] = [
  { value: 'solid', label: 'Sólida' },
  { value: 'gradient', label: 'Gradiente' },
  { value: 'double', label: 'Dupla' },
  { value: 'dashed', label: 'Tracejada' },
  { value: 'glow', label: 'Brilho Neon' },
];

export function AvatarStudioPage() {
  const { user } = useAuth();
  const [profiles, setProfiles] = useState<PartnerAvatarProfile[]>([]);
  const [frames, setFrames] = useState<AvatarFrameDto[]>([]);
  const [selectedUsername, setSelectedUsername] = useState<CoupleUsername>(
    user?.username ?? 'thiago',
  );

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [applyingFrame, setApplyingFrame] = useState<string | null>(null);
  const [confirmingDeleteFrameId, setConfirmingDeleteFrameId] = useState<string | null>(null);
  const [deletingFrameId, setDeletingFrameId] = useState<string | null>(null);

  // 1:1 Crop state
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [cropPreviewUrl, setCropPreviewUrl] = useState<string | null>(null);
  const [cropImageSize, setCropImageSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffsetX, setCropOffsetX] = useState(0);
  const [cropOffsetY, setCropOffsetY] = useState(0);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // Custom frame creator / editor state
  const [editingFrameId, setEditingFrameId] = useState<string | null>(null);
  const [draft, setDraft] = useState<FrameDraftState>(DEFAULT_DRAFT);
  const [uploadingOverlay, setUploadingOverlay] = useState(false);
  const [creatingFrame, setCreatingFrame] = useState(false);
  const [creatorError, setCreatorError] = useState<string | null>(null);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const overlayInputRef = useRef<HTMLInputElement | null>(null);
  const editorSectionRef = useRef<HTMLElement | null>(null);
  const tabRefs = useRef<Partial<Record<CoupleUsername, HTMLButtonElement | null>>>({});

  const loadData = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const [profilesRes, framesRes] = await Promise.all([
        apiFetch<{ profiles: PartnerAvatarProfile[] }>('/api/avatars/profiles'),
        apiFetch<{ frames: AvatarFrameDto[] }>('/api/avatars/frames'),
      ]);
      setProfiles(profilesRes.profiles);
      setFrames(framesRes.frames);
    } catch (err) {
      setLoadError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar o estúdio de avatares.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!cropFile || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      setCropPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(cropFile);
    setCropPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [cropFile]);

  const activeProfile = useMemo(() => {
    return (
      profiles.find((p) => p.username === selectedUsername) ??
      profiles[0] ??
      null
    );
  }, [profiles, selectedUsername]);

  const presetFrames = useMemo(
    () => frames.filter((f) => f.isPreset),
    [frames],
  );
  const customFrames = useMemo(
    () => frames.filter((f) => !f.isPreset),
    [frames],
  );

  const draftPreviewFrame: AvatarFrameDto = useMemo(
    () => ({
      id: 'preview-draft',
      name: draft.name.trim() || 'Prévia',
      isPreset: false,
      config: {
        borderStyle: draft.borderStyle,
        primaryColor: draft.primaryColor,
        secondaryColor: draft.secondaryColor,
        thickness: draft.thickness,
        glowIntensity: draft.borderStyle === 'glow' ? draft.glowIntensity : undefined,
        badgeText: draft.badgeText.trim() || null,
        badgeBgColor: draft.badgeText.trim() ? draft.badgeBgColor : null,
        badgeTextColor: draft.badgeText.trim() ? draft.badgeTextColor : null,
        overlayScale: draft.overlayUrl ? draft.overlayScale : undefined,
        overlayOffsetX: draft.overlayUrl ? draft.overlayOffsetX : undefined,
        overlayOffsetY: draft.overlayUrl ? draft.overlayOffsetY : undefined,
      },
      overlayMediaId: draft.overlayMediaId,
      overlayUrl: draft.overlayUrl,
      createdAt: new Date().toISOString(),
    }),
    [draft],
  );

  function cancelCrop() {
    setCropFile(null);
    setCropImageSize(null);
    setCropZoom(1);
    setCropOffsetX(0);
    setCropOffsetY(0);
  }

  function selectPartner(username: CoupleUsername) {
    setSelectedUsername(username);
    setConfirmingDeleteFrameId(null);
    cancelCrop();
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (profiles.length < 2) {
      return;
    }
    const currentIndex = profiles.findIndex(
      (p) => p.username === selectedUsername,
    );
    if (currentIndex === -1) {
      return;
    }
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % profiles.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + profiles.length) % profiles.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = profiles.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      const target = profiles[nextIndex];
      if (target) {
        selectPartner(target.username);
        tabRefs.current[target.username]?.focus();
      }
    }
  }

  function handlePickAvatarFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    setActionError(null);
    setCropImageSize(null);
    setCropZoom(1);
    setCropOffsetX(0);
    setCropOffsetY(0);
    setCropFile(file);
  }

  async function handleSaveCroppedAvatar() {
    if (!cropFile || !activeProfile) {
      return;
    }
    setActionError(null);
    setUploadingAvatar(true);
    try {
      const cropped = await cropImageToSquareBlob(cropFile, {
        size: 512,
        zoom: cropZoom,
        offsetX: cropOffsetX,
        offsetY: cropOffsetY,
      });
      const uploaded = await apiUploadImage(cropped, 'private_avatar');
      const updated = await apiFetch<PartnerAvatarProfile>(
        `/api/avatars/profiles/${activeProfile.username}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ avatarMediaId: uploaded.id }),
        },
      );
      setProfiles((prev) =>
        prev.map((p) => (p.username === updated.username ? updated : p)),
      );
      cancelCrop();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar a foto de avatar.',
      );
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleRemoveAvatarPhoto() {
    if (!activeProfile) {
      return;
    }
    setActionError(null);
    setUploadingAvatar(true);
    try {
      const updated = await apiFetch<PartnerAvatarProfile>(
        `/api/avatars/profiles/${activeProfile.username}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ avatarMediaId: null }),
        },
      );
      setProfiles((prev) =>
        prev.map((p) => (p.username === updated.username ? updated : p)),
      );
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível remover a foto de avatar.',
      );
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleApplyFrame(frameId: string | null) {
    if (!activeProfile) {
      return;
    }
    setActionError(null);
    setApplyingFrame(frameId ?? 'none');
    try {
      const updated = await apiFetch<PartnerAvatarProfile>(
        `/api/avatars/profiles/${activeProfile.username}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ activeFrameId: frameId }),
        },
      );
      setProfiles((prev) =>
        prev.map((p) => (p.username === updated.username ? updated : p)),
      );
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível aplicar a moldura agora.',
      );
    } finally {
      setApplyingFrame(null);
    }
  }

  async function handleOverlayUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    setCreatorError(null);
    setUploadingOverlay(true);
    try {
      const uploaded = await apiUploadImage(file, 'private_frame');
      setDraft((prev) => ({
        ...prev,
        overlayMediaId: uploaded.id,
        overlayUrl: uploaded.url,
      }));
    } catch (err) {
      setCreatorError(
        err instanceof ApiError
          ? err.message
          : 'Falha ao enviar o PNG de sobreposição.',
      );
    } finally {
      setUploadingOverlay(false);
    }
  }

  function startEditingFrame(frame: AvatarFrameDto) {
    setCreatorError(null);
    setConfirmingDeleteFrameId(null);
    setEditingFrameId(frame.id);
    setDraft({
      name: frame.name,
      borderStyle: frame.config.borderStyle,
      primaryColor: frame.config.primaryColor,
      secondaryColor: frame.config.secondaryColor ?? NEON_SUAVE_TOKENS.blue,
      thickness: frame.config.thickness,
      glowIntensity: frame.config.glowIntensity ?? 12,
      badgeText: frame.config.badgeText ?? '',
      badgeBgColor: frame.config.badgeBgColor ?? NEON_SUAVE_TOKENS.pink,
      badgeTextColor: frame.config.badgeTextColor ?? NEON_SUAVE_TOKENS.canvas,
      overlayMediaId: frame.overlayMediaId,
      overlayUrl: frame.overlayUrl,
      overlayScale: resolveOverlayScale(frame.config.overlayScale),
      overlayOffsetX: resolveOverlayOffset(frame.config.overlayOffsetX),
      overlayOffsetY: resolveOverlayOffset(frame.config.overlayOffsetY),
    });
    editorSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  function cancelEditingFrame() {
    setEditingFrameId(null);
    setCreatorError(null);
    setDraft(DEFAULT_DRAFT);
  }

  async function handleCreateFrame(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = draft.name.trim();
    if (!name) {
      setCreatorError('Informe um nome para a moldura.');
      return;
    }

    const badgeText = draft.badgeText.trim();
    setCreatorError(null);
    setCreatingFrame(true);
    const payload = {
      name,
      config: {
        borderStyle: draft.borderStyle,
        primaryColor: draft.primaryColor.toUpperCase(),
        secondaryColor: draft.secondaryColor.toUpperCase(),
        thickness: draft.thickness,
        glowIntensity:
          draft.borderStyle === 'glow' ? draft.glowIntensity : undefined,
        badgeText: badgeText.length > 0 ? badgeText : null,
        badgeBgColor:
          badgeText.length > 0 ? draft.badgeBgColor.toUpperCase() : null,
        badgeTextColor:
          badgeText.length > 0 ? draft.badgeTextColor.toUpperCase() : null,
        overlayScale: draft.overlayMediaId ? draft.overlayScale : undefined,
        overlayOffsetX: draft.overlayMediaId ? draft.overlayOffsetX : undefined,
        overlayOffsetY: draft.overlayMediaId ? draft.overlayOffsetY : undefined,
      },
      overlayMediaId: draft.overlayMediaId,
    };

    try {
      if (editingFrameId) {
        const updated = await apiFetch<AvatarFrameDto>(
          `/api/avatars/frames/${editingFrameId}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          },
        );
        setFrames((prev) =>
          prev.map((f) => (f.id === updated.id ? updated : f)),
        );
        setProfiles((prev) =>
          prev.map((p) =>
            p.activeFrame?.id === updated.id
              ? { ...p, activeFrame: updated }
              : p,
          ),
        );
        setEditingFrameId(null);
        setDraft(DEFAULT_DRAFT);
      } else {
        const created = await apiFetch<AvatarFrameDto>('/api/avatars/frames', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFrames((prev) => [...prev, created]);
        setDraft(DEFAULT_DRAFT);
      }
    } catch (err) {
      setCreatorError(
        err instanceof ApiError
          ? err.message
          : editingFrameId
            ? 'Não foi possível salvar as alterações da moldura.'
            : 'Não foi possível criar a moldura agora.',
      );
    } finally {
      setCreatingFrame(false);
    }
  }

  async function handleDeleteFrame(frameId: string) {
    setActionError(null);
    setDeletingFrameId(frameId);
    try {
      await apiFetch<{ ok: boolean }>(`/api/avatars/frames/${frameId}`, {
        method: 'DELETE',
      });
      setFrames((prev) => prev.filter((f) => f.id !== frameId));
      setProfiles((prev) =>
        prev.map((p) =>
          p.activeFrame?.id === frameId ? { ...p, activeFrame: null } : p,
        ),
      );
      if (editingFrameId === frameId) {
        cancelEditingFrame();
      }
      setConfirmingDeleteFrameId(null);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir a moldura.',
      );
    } finally {
      setDeletingFrameId(null);
    }
  }

  function renderFrameCard(frame: AvatarFrameDto) {
    const isActive = activeProfile?.activeFrame?.id === frame.id;
    const isApplying = applyingFrame === frame.id;
    const isConfirmingDelete = confirmingDeleteFrameId === frame.id;
    const isDeleting = deletingFrameId === frame.id;

    return (
      <div
        key={frame.id}
        data-frame-card={frame.id}
        className={[
          'flex flex-col gap-3 rounded-[16px] border p-4 transition-colors',
          isActive
            ? 'border-[rgba(255,77,148,0.55)] bg-[var(--nos-elevated)]'
            : 'border-[var(--nos-border-subtle)] bg-[var(--nos-surface)]',
        ].join(' ')}
      >
        <div className="flex items-center gap-3">
          <FramedAvatar
            displayName={activeProfile?.displayName ?? 'Nós'}
            avatarUrl={activeProfile?.avatarUrl ?? null}
            frame={frame}
            size={56}
          />
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-[15px] font-semibold leading-tight text-[var(--nos-ink-primary)]">
              {frame.name}
            </p>
            <p className="m-0 mt-1 text-[12px] text-[var(--nos-ink-secondary)]">
              {frame.isPreset ? 'Padrão Neon Suave' : 'Personalizada'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isApplying || isActive}
            onClick={() => void handleApplyFrame(frame.id)}
            className={[
              'inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[12px] px-3 text-[13px] font-semibold transition-colors disabled:cursor-default',
              isActive
                ? 'bg-[var(--nos-green-soft)] text-[var(--nos-green-text)]'
                : 'border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-primary)] hover:bg-[var(--nos-elevated)]',
            ].join(' ')}
          >
            {isActive ? (
              <>
                <Check size={15} strokeWidth={2} aria-hidden="true" />
                <span>Ativa</span>
              </>
            ) : (
              <span>{isApplying ? 'Aplicando...' : 'Aplicar'}</span>
            )}
          </button>

          {!frame.isPreset ? (
            <>
              <button
                type="button"
                disabled={isDeleting}
                aria-label={`Editar moldura ${frame.name}`}
                onClick={() => startEditingFrame(frame)}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)] transition-colors hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)] disabled:opacity-45"
              >
                <Pencil size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={isDeleting}
                aria-label={`Excluir moldura ${frame.name}`}
                onClick={() =>
                  setConfirmingDeleteFrameId((prev) =>
                    prev === frame.id ? null : frame.id,
                  )
                }
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)] transition-colors hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)] disabled:opacity-45"
              >
                <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </>
          ) : null}
        </div>

        {!frame.isPreset && isConfirmingDelete ? (
          <div
            role="group"
            aria-label={`Confirmar exclusão da moldura ${frame.name}`}
            className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3 py-2 text-[12px] text-[var(--nos-ink-primary)]"
          >
            <span>Excluir moldura?</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setConfirmingDeleteFrameId(null)}
                className="min-h-[44px] rounded-[10px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-2.5 text-[12px] font-medium text-[var(--nos-ink-secondary)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleDeleteFrame(frame.id)}
                className="min-h-[44px] rounded-[10px] bg-[var(--nos-ink-primary)] px-2.5 text-[12px] font-semibold text-[var(--nos-canvas)] disabled:opacity-45"
              >
                Confirmar
              </button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <Link
          to="/app/hub"
          className="inline-flex min-h-[44px] w-fit items-center gap-1.5 rounded-[12px] px-2 -ml-2 text-[14px] font-medium text-[var(--nos-ink-secondary)] transition-colors hover:bg-[var(--nos-surface)] hover:text-[var(--nos-ink-primary)]"
        >
          <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>Voltar ao Hub</span>
        </Link>

        <div className="flex flex-col gap-1">
          <p className="m-0 text-[12px] font-medium tracking-[0.04em] text-[var(--nos-pink-text)] uppercase">
            Estúdio privado
          </p>
          <h1 className="font-display m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
            Avatares &amp; Molduras
          </h1>
          <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
            Estas fotos e molduras aparecem apenas no app autenticado, nunca na
            vitrine pública.
          </p>
        </div>
      </header>

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-4 py-3 text-[14px] leading-[1.45] text-[var(--nos-ink-primary)]"
        >
          <span className="flex items-center gap-2.5">
            <AlertCircle
              size={18}
              strokeWidth={1.75}
              aria-hidden="true"
              className="shrink-0 text-[var(--nos-ink-primary)]"
            />
            <span>{loadError}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadData()}
            className="nos-btn-secondary px-3 text-[13px]"
          >
            Tentar novamente
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="nos-card p-6 text-[14px] text-[var(--nos-ink-secondary)]">
          Carregando perfis e molduras...
        </div>
      ) : loadError && profiles.length === 0 ? null : (
        <>
          {/* Partner switcher */}
          <div
            role="tablist"
            aria-label="Selecionar perfil"
            className="grid grid-cols-2 gap-1 rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] p-1"
          >
            {profiles.map((profile) => {
              const selected = activeProfile?.username === profile.username;
              return (
                <button
                  key={profile.username}
                  ref={(el) => {
                    tabRefs.current[profile.username] = el;
                  }}
                  id={`tab-avatar-${profile.username}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls="panel-avatar-editor"
                  tabIndex={selected ? 0 : -1}
                  onClick={() => selectPartner(profile.username)}
                  onKeyDown={handleTabKeyDown}
                  className={[
                    'min-h-[44px] rounded-[10px] px-4 text-[14px] font-medium transition-colors',
                    selected
                      ? 'bg-[var(--nos-elevated)] text-[var(--nos-pink-text)]'
                      : 'text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
                  ].join(' ')}
                >
                  {profile.displayName}
                </button>
              );
            })}
          </div>

          {actionError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] leading-[1.45] text-[var(--nos-ink-primary)]"
            >
              <AlertCircle
                size={16}
                strokeWidth={1.75}
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
              />
              <span>{actionError}</span>
            </div>
          ) : null}

          {/* Active profile preview + 1:1 photo upload/crop */}
          {activeProfile ? (
            <section
              id="panel-avatar-editor"
              role="tabpanel"
              aria-labelledby={`tab-avatar-${activeProfile.username}`}
              tabIndex={0}
              className="nos-card flex flex-col gap-5 p-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nos-pink-text)]"
            >
              <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
                <FramedAvatar
                  displayName={activeProfile.displayName}
                  avatarUrl={activeProfile.avatarUrl}
                  frame={activeProfile.activeFrame}
                  size={104}
                />

                <div className="flex min-w-0 flex-1 flex-col items-center gap-3 text-center sm:items-start sm:text-left">
                  <div>
                    <h2 className="font-display m-0 text-[22px] font-semibold leading-tight text-[var(--nos-ink-primary)]">
                      {activeProfile.displayName}
                    </h2>
                    <p className="m-0 mt-1 text-[13px] text-[var(--nos-ink-secondary)]">
                      @{activeProfile.username} · Moldura:{' '}
                      <span className="text-[var(--nos-ink-primary)]">
                        {activeProfile.activeFrame?.name ?? 'Sem moldura'}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handlePickAvatarFile}
                      className="sr-only"
                      aria-label="Escolher foto de avatar"
                    />
                    <button
                      type="button"
                      disabled={uploadingAvatar}
                      onClick={() => avatarInputRef.current?.click()}
                      className="nos-btn-primary"
                    >
                      <Upload size={16} strokeWidth={2} aria-hidden="true" />
                      <span>Trocar foto</span>
                    </button>

                    {activeProfile.avatarMediaId ? (
                      <button
                        type="button"
                        disabled={uploadingAvatar}
                        onClick={() => void handleRemoveAvatarPhoto()}
                        className="nos-btn-secondary"
                      >
                        Remover foto
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>

              {cropFile ? (
                <div className="flex flex-col gap-4 rounded-[16px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display m-0 text-[16px] font-semibold text-[var(--nos-ink-primary)]">
                      Ajustar recorte 1:1
                    </h3>
                    <button
                      type="button"
                      onClick={cancelCrop}
                      aria-label="Cancelar recorte"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)]"
                    >
                      <X size={18} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex flex-col items-center gap-5 sm:flex-row">
                    <div className="relative h-44 w-44 shrink-0 overflow-hidden rounded-full border-2 border-[var(--nos-pink)] bg-[var(--nos-canvas)]">
                      {cropPreviewUrl ? (
                        (() => {
                          const rect = cropImageSize
                            ? computeSquareCropRect(
                                cropImageSize.width,
                                cropImageSize.height,
                                cropZoom,
                                cropOffsetX,
                                cropOffsetY,
                              )
                            : null;
                          const previewStyle =
                            rect && rect.side > 0 && cropImageSize
                              ? {
                                  position: 'absolute' as const,
                                  maxWidth: 'none',
                                  maxHeight: 'none',
                                  width: `${(cropImageSize.width / rect.side) * 100}%`,
                                  height: `${(cropImageSize.height / rect.side) * 100}%`,
                                  left: `${-(rect.sx / rect.side) * 100}%`,
                                  top: `${-(rect.sy / rect.side) * 100}%`,
                                }
                              : undefined;
                          return (
                            <img
                              src={cropPreviewUrl}
                              alt="Prévia do recorte 1:1"
                              style={previewStyle}
                              onLoad={(e) => {
                                const img = e.currentTarget;
                                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                                  setCropImageSize({
                                    width: img.naturalWidth,
                                    height: img.naturalHeight,
                                  });
                                }
                              }}
                              className={
                                previewStyle
                                  ? 'select-none'
                                  : 'h-full w-full object-cover select-none'
                              }
                            />
                          );
                        })()
                      ) : (
                        <div className="flex h-full w-full items-center justify-center px-3 text-center text-[12px] text-[var(--nos-ink-secondary)]">
                          {cropFile.name}
                        </div>
                      )}
                    </div>

                    <div className="flex w-full flex-1 flex-col gap-3">
                      <label className="flex flex-col gap-1 text-[13px] font-medium text-[var(--nos-ink-primary)]">
                        <span className="flex justify-between">
                          <span>Zoom</span>
                          <span className="tabular-nums-nos text-[var(--nos-ink-secondary)]">
                            {cropZoom.toFixed(2)}×
                          </span>
                        </span>
                        <input
                          type="range"
                          min={MIN_AVATAR_ZOOM}
                          max={MAX_AVATAR_ZOOM}
                          step={0.05}
                          value={cropZoom}
                          onChange={(e) => setCropZoom(Number(e.target.value))}
                          className="min-h-[44px] w-full accent-[var(--nos-pink)]"
                        />
                      </label>

                      <label className="flex flex-col gap-1 text-[13px] font-medium text-[var(--nos-ink-primary)]">
                        <span>Posição horizontal</span>
                        <input
                          type="range"
                          min={-1}
                          max={1}
                          step={0.05}
                          value={cropOffsetX}
                          onChange={(e) => setCropOffsetX(Number(e.target.value))}
                          className="min-h-[44px] w-full accent-[var(--nos-pink)]"
                        />
                      </label>

                      <label className="flex flex-col gap-1 text-[13px] font-medium text-[var(--nos-ink-primary)]">
                        <span>Posição vertical</span>
                        <input
                          type="range"
                          min={-1}
                          max={1}
                          step={0.05}
                          value={cropOffsetY}
                          onChange={(e) => setCropOffsetY(Number(e.target.value))}
                          className="min-h-[44px] w-full accent-[var(--nos-pink)]"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--nos-border-subtle)] pt-3">
                    <button
                      type="button"
                      onClick={cancelCrop}
                      className="nos-btn-secondary"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={uploadingAvatar}
                      onClick={() => void handleSaveCroppedAvatar()}
                      className="nos-btn-primary"
                    >
                      {uploadingAvatar ? 'Enviando...' : 'Recortar e salvar'}
                    </button>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {/* Preset Frame Gallery */}
          <section aria-label="Molduras padrão" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display m-0 text-[20px] font-semibold tracking-[-0.015em] text-[var(--nos-ink-primary)]">
                Molduras Neon Suave
              </h2>
              <button
                type="button"
                disabled={
                  applyingFrame === 'none' || !activeProfile?.activeFrame
                }
                onClick={() => void handleApplyFrame(null)}
                className="nos-btn-secondary px-3 text-[13px]"
              >
                {activeProfile?.activeFrame ? 'Remover moldura' : 'Sem moldura'}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {presetFrames.map(renderFrameCard)}
            </div>
          </section>

          {/* Custom Frame Gallery */}
          <section
            aria-label="Molduras personalizadas"
            className="flex flex-col gap-3"
          >
            <h2 className="font-display m-0 text-[20px] font-semibold tracking-[-0.015em] text-[var(--nos-ink-primary)]">
              Suas molduras personalizadas
            </h2>

            {customFrames.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {customFrames.map(renderFrameCard)}
              </div>
            ) : (
              <div className="nos-card p-5 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
                Nenhuma moldura personalizada criada ainda. Use o estúdio abaixo
                para criar uma combinação exclusiva.
              </div>
            )}
          </section>

          {/* Custom Frame Creator / Editor */}
          <section
            ref={editorSectionRef}
            aria-label={
              editingFrameId
                ? 'Editar moldura personalizada'
                : 'Criar moldura personalizada'
            }
            className="nos-card p-5"
          >
            <form
              onSubmit={(e) => void handleCreateFrame(e)}
              className="flex flex-col gap-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-col gap-1">
                  <h2 className="font-display m-0 inline-flex items-center gap-2 text-[20px] font-semibold tracking-[-0.015em] text-[var(--nos-ink-primary)]">
                    <Sparkles
                      size={18}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="text-[var(--nos-pink-text)]"
                    />
                    <span>
                      {editingFrameId
                        ? 'Editar moldura personalizada'
                        : 'Criar moldura personalizada'}
                    </span>
                  </h2>
                  <p className="m-0 text-[13px] text-[var(--nos-ink-secondary)]">
                    Combine cores, bordas CSS/SVG, selo curto (até 6 caracteres) ou
                    um PNG transparente de sobreposição.
                  </p>
                </div>
                {editingFrameId ? (
                  <button
                    type="button"
                    onClick={cancelEditingFrame}
                    className="nos-btn-secondary px-3 text-[13px]"
                  >
                    Cancelar edição
                  </button>
                ) : null}
              </div>

              <div className="flex items-center gap-6 rounded-[16px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-6">
                <FramedAvatar
                  displayName={activeProfile?.displayName ?? 'Nós'}
                  avatarUrl={activeProfile?.avatarUrl ?? null}
                  frame={draftPreviewFrame}
                  size={84}
                />
                <div className="min-w-0">
                  <p className="m-0 text-[14px] font-semibold text-[var(--nos-ink-primary)]">
                    {draft.name.trim() || 'Prévia ao vivo'}
                  </p>
                  <p className="m-0 mt-1 text-[12px] text-[var(--nos-ink-secondary)]">
                    Estilo:{' '}
                    {BORDER_STYLE_OPTIONS.find(
                      (o) => o.value === draft.borderStyle,
                    )?.label ?? draft.borderStyle}
                    {draft.overlayUrl ? ' · PNG ativo' : ''}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="frame-name"
                    className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                  >
                    Nome da moldura
                  </label>
                  <input
                    id="frame-name"
                    type="text"
                    maxLength={60}
                    value={draft.name}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, name: e.target.value }))
                    }
                    placeholder="Ex: Nosso Aniversário"
                    className="nos-input"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="frame-style"
                    className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                  >
                    Estilo da borda
                  </label>
                  <select
                    id="frame-style"
                    value={draft.borderStyle}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        borderStyle: e.target.value as FrameBorderStyle,
                      }))
                    }
                    className="nos-input"
                  >
                    {BORDER_STYLE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3.5 py-2 text-[13px] font-medium text-[var(--nos-ink-primary)]">
                  <span>Cor principal</span>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums-nos text-[12px] text-[var(--nos-ink-secondary)] uppercase">
                      {draft.primaryColor}
                    </span>
                    <input
                      aria-label="Cor principal"
                      type="color"
                      value={draft.primaryColor}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          primaryColor: e.target.value,
                        }))
                      }
                      className="h-11 w-11 cursor-pointer rounded-[8px] border-0 bg-transparent p-0"
                    />
                  </div>
                </label>

                <label className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3.5 py-2 text-[13px] font-medium text-[var(--nos-ink-primary)]">
                  <span>Cor secundária</span>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums-nos text-[12px] text-[var(--nos-ink-secondary)] uppercase">
                      {draft.secondaryColor}
                    </span>
                    <input
                      aria-label="Cor secundária"
                      type="color"
                      value={draft.secondaryColor}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          secondaryColor: e.target.value,
                        }))
                      }
                      className="h-11 w-11 cursor-pointer rounded-[8px] border-0 bg-transparent p-0"
                    />
                  </div>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-[13px] font-medium text-[var(--nos-ink-primary)]">
                  <span className="flex justify-between">
                    <span>Espessura da borda</span>
                    <span className="tabular-nums-nos text-[var(--nos-ink-secondary)]">
                      {draft.thickness}px
                    </span>
                  </span>
                  <input
                    type="range"
                    min={2}
                    max={8}
                    step={1}
                    value={draft.thickness}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        thickness: Number(e.target.value),
                      }))
                    }
                    className="min-h-[44px] w-full accent-[var(--nos-pink)]"
                  />
                </label>

                {draft.borderStyle === 'glow' ? (
                  <label className="flex flex-col gap-1 text-[13px] font-medium text-[var(--nos-ink-primary)]">
                    <span className="flex justify-between">
                      <span>Intensidade do brilho</span>
                      <span className="tabular-nums-nos text-[var(--nos-ink-secondary)]">
                        {draft.glowIntensity}px
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={24}
                      step={2}
                      value={draft.glowIntensity}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          glowIntensity: Number(e.target.value),
                        }))
                      }
                      className="min-h-[44px] w-full accent-[var(--nos-pink)]"
                    />
                  </label>
                ) : null}
              </div>

              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="frame-badge"
                    className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                  >
                    Texto do selo
                  </label>
                  <input
                    id="frame-badge"
                    type="text"
                    maxLength={6}
                    value={draft.badgeText}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        badgeText: e.target.value,
                      }))
                    }
                    placeholder="Opcional (ex: T+N)"
                    className="nos-input"
                  />
                </div>

                {draft.badgeText.trim().length > 0 ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3.5 py-2 text-[13px] font-medium text-[var(--nos-ink-primary)]">
                      <span>Fundo do selo</span>
                      <input
                        aria-label="Fundo do selo"
                        type="color"
                        value={draft.badgeBgColor}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            badgeBgColor: e.target.value,
                          }))
                        }
                        className="h-11 w-11 cursor-pointer rounded-[8px] border-0 bg-transparent p-0"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3.5 py-2 text-[13px] font-medium text-[var(--nos-ink-primary)]">
                      <span>Texto do selo (cor)</span>
                      <input
                        aria-label="Cor do texto do selo"
                        type="color"
                        value={draft.badgeTextColor}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            badgeTextColor: e.target.value,
                          }))
                        }
                        className="h-11 w-11 cursor-pointer rounded-[8px] border-0 bg-transparent p-0"
                      />
                    </label>
                  </div>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <input
                  ref={overlayInputRef}
                  type="file"
                  accept="image/png,image/webp"
                  onChange={(e) => void handleOverlayUpload(e)}
                  className="sr-only"
                  aria-label="Enviar PNG de sobreposição"
                />
                <button
                  type="button"
                  disabled={uploadingOverlay}
                  onClick={() => overlayInputRef.current?.click()}
                  className="nos-btn-secondary"
                >
                  <ImagePlus size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {uploadingOverlay
                      ? 'Enviando PNG...'
                      : draft.overlayUrl
                        ? 'Trocar PNG de sobreposição'
                        : 'PNG de sobreposição (opcional)'}
                  </span>
                </button>
                {draft.overlayUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        overlayMediaId: null,
                        overlayUrl: null,
                        overlayScale: DEFAULT_OVERLAY_SCALE,
                        overlayOffsetX: DEFAULT_OVERLAY_OFFSET,
                        overlayOffsetY: DEFAULT_OVERLAY_OFFSET,
                      }))
                    }
                    className="nos-btn-secondary px-3 text-[13px]"
                  >
                    Remover PNG
                  </button>
                ) : null}
              </div>

              {draft.overlayUrl ? (
                <div className="flex flex-col gap-3.5 rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-4">
                  <div className="flex flex-col items-center gap-2 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] p-5">
                    <FramedAvatar
                      displayName={activeProfile?.displayName ?? 'Nós'}
                      avatarUrl={activeProfile?.avatarUrl ?? null}
                      frame={draftPreviewFrame}
                      size={96}
                    />
                    <span className="text-[12px] text-[var(--nos-ink-secondary)]">
                      Prévia do posicionamento do PNG
                    </span>
                  </div>

                  <label className="flex flex-col gap-1 text-[13px] font-medium text-[var(--nos-ink-primary)]">
                    <span className="flex justify-between">
                      <span>Tamanho do PNG de sobreposição</span>
                      <span className="tabular-nums-nos text-[var(--nos-ink-secondary)]">
                        {Math.round(draft.overlayScale * 100)}%
                      </span>
                    </span>
                    <input
                      type="range"
                      min={MIN_OVERLAY_SCALE}
                      max={MAX_OVERLAY_SCALE}
                      step={0.05}
                      value={draft.overlayScale}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          overlayScale: Number(e.target.value),
                        }))
                      }
                      className="min-h-[44px] w-full accent-[var(--nos-pink)]"
                    />
                  </label>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-[13px] font-medium text-[var(--nos-ink-primary)]">
                      <span className="flex justify-between">
                        <span>Posição horizontal do PNG</span>
                        <span className="tabular-nums-nos text-[var(--nos-ink-secondary)]">
                          {formatSignedPct(draft.overlayOffsetX)}
                        </span>
                      </span>
                      <input
                        type="range"
                        min={MIN_OVERLAY_OFFSET}
                        max={MAX_OVERLAY_OFFSET}
                        step={2}
                        value={draft.overlayOffsetX}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            overlayOffsetX: Number(e.target.value),
                          }))
                        }
                        className="min-h-[44px] w-full accent-[var(--nos-pink)]"
                      />
                    </label>

                    <label className="flex flex-col gap-1 text-[13px] font-medium text-[var(--nos-ink-primary)]">
                      <span className="flex justify-between">
                        <span>Posição vertical do PNG</span>
                        <span className="tabular-nums-nos text-[var(--nos-ink-secondary)]">
                          {formatSignedPct(draft.overlayOffsetY)}
                        </span>
                      </span>
                      <input
                        type="range"
                        min={MIN_OVERLAY_OFFSET}
                        max={MAX_OVERLAY_OFFSET}
                        step={2}
                        value={draft.overlayOffsetY}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            overlayOffsetY: Number(e.target.value),
                          }))
                        }
                        className="min-h-[44px] w-full accent-[var(--nos-pink)]"
                      />
                    </label>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <span className="text-[12px] font-medium text-[var(--nos-ink-secondary)]">
                      Atalhos de posição (ex.: mascote no canto ou coroa no topo)
                    </span>
                    <div
                      role="group"
                      aria-label="Atalhos de posição do PNG"
                      className="flex flex-wrap gap-1.5"
                    >
                      {OVERLAY_POSITION_PRESETS.map((preset) => {
                        const active =
                          draft.overlayOffsetX === preset.x &&
                          draft.overlayOffsetY === preset.y;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                overlayOffsetX: preset.x,
                                overlayOffsetY: preset.y,
                              }))
                            }
                            className={[
                              'inline-flex min-h-[44px] items-center rounded-[10px] border px-3 text-[12px] font-medium transition-colors',
                              active
                                ? 'border-[rgba(255,77,148,0.45)] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]'
                                : 'border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
                            ].join(' ')}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : null}

              {creatorError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] leading-[1.45] text-[var(--nos-ink-primary)]"
                >
                  <AlertCircle
                    size={16}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
                  />
                  <span>{creatorError}</span>
                </div>
              ) : null}

              <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--nos-border-subtle)] pt-3">
                {editingFrameId ? (
                  <button
                    type="button"
                    onClick={cancelEditingFrame}
                    className="nos-btn-secondary"
                  >
                    Cancelar
                  </button>
                ) : null}
                <button
                  type="submit"
                  disabled={creatingFrame || uploadingOverlay}
                  className="nos-btn-primary w-full sm:w-auto"
                >
                  {creatingFrame
                    ? editingFrameId
                      ? 'Salvando...'
                      : 'Criando...'
                    : editingFrameId
                      ? 'Salvar moldura'
                      : 'Criar moldura'}
                </button>
              </div>
            </form>
          </section>
        </>
      )}
    </div>
  );
}
