import type {
  AccentColor,
  CounterDto,
  CounterMode,
  PartnerAvatarProfile,
  PostDto,
  PostLikeResponse,
} from '@nos/shared';
import {
  AlertCircle,
  CalendarDays,
  Globe,
  Heart,
  ImagePlus,
  Lock,
  MapPin,
  MessageCircle,
  Plus,
  Target,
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
} from 'react';
import { Link } from 'react-router-dom';
import { CounterStrip } from '../components/CounterStrip';
import { DateInputBr } from '../components/DateInputBr';
import { FramedAvatar } from '../components/FramedAvatar';
import {
  PhotoLightbox,
  type LightboxPhoto,
} from '../components/PhotoLightbox';
import { PostCard } from '../components/PostCard';
import { QuickPushBar } from '../components/QuickPushBar';
import { useAuth } from '../context/AuthContext';
import {
  ApiError,
  apiFetch,
  apiUploadImage,
  type MediaUploadResponse,
} from '../lib/api';
import { getLocalTodayIsoDate } from '../lib/dates';

type VisibilityFilter = 'all' | 'public' | 'private';

interface CounterFormState {
  title: string;
  mode: CounterMode;
  referenceDate: string;
  accentColor: AccentColor;
  isPublic: boolean;
  showInCalendar: boolean;
}

const QUICK_LINKS = [
  { label: 'Nós', to: '/app/nos', icon: Heart },
  { label: 'Chat', to: '/app/chat', icon: MessageCircle },
  { label: 'Mapa', to: '/app/mapa', icon: MapPin },
  { label: 'Hub', to: '/app/hub', icon: Target },
] as const;

const ACCENT_OPTIONS: readonly { value: AccentColor; label: string; dotClass: string }[] = [
  { value: 'pink', label: 'Rosa', dotClass: 'bg-[var(--nos-pink)]' },
  { value: 'blue', label: 'Azul', dotClass: 'bg-[var(--nos-blue)]' },
  { value: 'green', label: 'Verde', dotClass: 'bg-[var(--nos-green)]' },
];

const MAX_POST_PHOTOS = 10;

export function HomePage() {
  const { user } = useAuth();
  const [counters, setCounters] = useState<CounterDto[]>([]);
  const [posts, setPosts] = useState<PostDto[]>([]);
  const [profiles, setProfiles] = useState<PartnerAvatarProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [counterError, setCounterError] = useState<string | null>(null);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [feedError, setFeedError] = useState<string | null>(null);

  const [filter, setFilter] = useState<VisibilityFilter>('all');
  const [busyCounterId, setBusyCounterId] = useState<string | null>(null);
  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [pendingLikes, setPendingLikes] = useState<Record<string, boolean>>({});

  // Counter form state (create or edit)
  const [counterFormOpen, setCounterFormOpen] = useState(false);
  const [editingCounterId, setEditingCounterId] = useState<string | null>(null);
  const [confirmingDeleteCounter, setConfirmingDeleteCounter] = useState(false);
  const [savingCounter, setSavingCounter] = useState(false);
  const [counterForm, setCounterForm] = useState<CounterFormState>(() => ({
    title: '',
    mode: 'count_up',
    referenceDate: getLocalTodayIsoDate(),
    accentColor: 'pink',
    isPublic: true,
    showInCalendar: true,
  }));

  // Post composer state
  const [composerText, setComposerText] = useState('');
  const [composerPublic, setComposerPublic] = useState(false);
  const [composerMedia, setComposerMedia] = useState<MediaUploadResponse[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [submittingPost, setSubmittingPost] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [lightbox, setLightbox] = useState<{
    photos: readonly LightboxPhoto[];
    index: number;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const [countersRes, postsRes, profilesRes] = await Promise.all([
        apiFetch<{ counters: CounterDto[] }>('/api/counters'),
        apiFetch<{ posts: PostDto[] }>('/api/posts?visibility=all'),
        apiFetch<{ profiles: PartnerAvatarProfile[] }>('/api/avatars/profiles'),
      ]);
      setCounters(countersRes.counters);
      setPosts(postsRes.posts);
      setProfiles(profilesRes.profiles);
    } catch (err) {
      if (err instanceof ApiError) {
        setLoadError(err.message);
      } else {
        setLoadError('Não foi possível carregar seu espaço agora.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const profileByUsername = useMemo(() => {
    const map = new Map<string, PartnerAvatarProfile>();
    for (const p of profiles) {
      map.set(p.username, p);
    }
    return map;
  }, [profiles]);

  const currentUserProfile = user
    ? (profileByUsername.get(user.username) ?? null)
    : null;

  const filteredPosts = useMemo(() => {
    if (filter === 'public') {
      return posts.filter((p) => p.isPublic);
    }
    if (filter === 'private') {
      return posts.filter((p) => !p.isPublic);
    }
    return posts;
  }, [filter, posts]);

  function openCreateCounter() {
    setCounterError(null);
    setEditingCounterId(null);
    setConfirmingDeleteCounter(false);
    setCounterForm({
      title: '',
      mode: 'count_up',
      referenceDate: getLocalTodayIsoDate(),
      accentColor: 'pink',
      isPublic: true,
      showInCalendar: true,
    });
    setCounterFormOpen(true);
  }

  function openEditCounter(counter: CounterDto) {
    setCounterError(null);
    setEditingCounterId(counter.id);
    setConfirmingDeleteCounter(false);
    setCounterForm({
      title: counter.title,
      mode: counter.mode,
      referenceDate: counter.referenceDate,
      accentColor: counter.accentColor,
      isPublic: counter.isPublic,
      showInCalendar: counter.showInCalendar ?? true,
    });
    setCounterFormOpen(true);
  }

  function closeCounterForm() {
    setCounterError(null);
    setCounterFormOpen(false);
    setEditingCounterId(null);
    setConfirmingDeleteCounter(false);
  }

  async function handleSaveCounter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = counterForm.title.trim();
    if (!title) {
      setCounterError('Informe um título para o contador.');
      return;
    }

    setCounterError(null);
    setSavingCounter(true);
    try {
      if (editingCounterId) {
        const updated = await apiFetch<CounterDto>(
          `/api/counters/${editingCounterId}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              title,
              mode: counterForm.mode,
              referenceDate: counterForm.referenceDate,
              accentColor: counterForm.accentColor,
              isPublic: counterForm.isPublic,
              showInCalendar: counterForm.showInCalendar,
            }),
          },
        );
        setCounters((prev) =>
          prev.map((c) => (c.id === updated.id ? updated : c)),
        );
      } else {
        const created = await apiFetch<CounterDto>('/api/counters', {
          method: 'POST',
          body: JSON.stringify({
            title,
            mode: counterForm.mode,
            referenceDate: counterForm.referenceDate,
            accentColor: counterForm.accentColor,
            isPublic: counterForm.isPublic,
            showInCalendar: counterForm.showInCalendar,
            sortOrder: counters.length,
          }),
        });
        setCounters((prev) => [...prev, created]);
      }
      closeCounterForm();
    } catch (err) {
      setCounterError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar o contador.',
      );
    } finally {
      setSavingCounter(false);
    }
  }

  async function handleDeleteCounter() {
    if (!editingCounterId) {
      return;
    }
    setCounterError(null);
    setSavingCounter(true);
    try {
      await apiFetch<{ ok: boolean }>(`/api/counters/${editingCounterId}`, {
        method: 'DELETE',
      });
      setCounters((prev) => prev.filter((c) => c.id !== editingCounterId));
      closeCounterForm();
    } catch (err) {
      setCounterError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir o contador.',
      );
    } finally {
      setSavingCounter(false);
    }
  }

  async function handleResetCounter(counter: CounterDto) {
    setCounterError(null);
    setBusyCounterId(counter.id);
    try {
      const updated = await apiFetch<CounterDto>(
        `/api/counters/${counter.id}/reset`,
        { method: 'POST' },
      );
      setCounters((prev) =>
        prev.map((c) => (c.id === updated.id ? updated : c)),
      );
    } catch (err) {
      setCounterError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível zerar o contador.',
      );
    } finally {
      setBusyCounterId(null);
    }
  }

  async function handleSelectPhotos(event: ChangeEvent<HTMLInputElement>) {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) {
      return;
    }
    const files = Array.from(fileList);
    event.target.value = '';

    const remaining = MAX_POST_PHOTOS - composerMedia.length;
    if (remaining <= 0) {
      setComposerError(`Limite máximo de ${MAX_POST_PHOTOS} fotos por post.`);
      return;
    }

    const toUpload = files.slice(0, remaining);
    setComposerError(null);
    setUploadingMedia(true);
    try {
      const results = await Promise.allSettled(
        toUpload.map((file) => apiUploadImage(file, 'post')),
      );
      const succeeded: MediaUploadResponse[] = [];
      let failedCount = 0;
      let firstError: unknown = null;

      for (const result of results) {
        if (result.status === 'fulfilled') {
          succeeded.push(result.value);
        } else {
          failedCount += 1;
          if (firstError === null) {
            firstError = result.reason;
          }
        }
      }

      if (succeeded.length > 0) {
        setComposerMedia((prev) => [...prev, ...succeeded]);
      }

      if (failedCount > 0) {
        if (succeeded.length > 0) {
          setComposerError(
            `${
              failedCount === 1
                ? '1 foto falhou'
                : `${failedCount} fotos falharam`
            } ao enviar (${succeeded.length} ${
              succeeded.length === 1 ? 'adicionada' : 'adicionadas'
            }).`,
          );
        } else if (failedCount === 1 && firstError instanceof ApiError) {
          setComposerError(firstError.message);
        } else {
          setComposerError(
            failedCount === 1
              ? 'Falha ao enviar a foto.'
              : `${failedCount} fotos falharam ao enviar.`,
          );
        }
      }
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handlePublishPost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = composerText.trim();
    const mediaIds = composerMedia.map((m) => m.id);
    if (!content && mediaIds.length === 0) {
      setComposerError('Escreva um texto ou adicione pelo menos uma foto.');
      return;
    }

    setComposerError(null);
    setSubmittingPost(true);
    try {
      const created = await apiFetch<PostDto>('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content,
          mediaIds,
          isPublic: composerPublic,
        }),
      });
      setPosts((prev) => [created, ...prev]);
      setComposerText('');
      setComposerMedia([]);
      setComposerPublic(false);
      if (
        (filter === 'public' && !created.isPublic) ||
        (filter === 'private' && created.isPublic)
      ) {
        setFilter('all');
      }
    } catch (err) {
      setComposerError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível publicar o post agora.',
      );
    } finally {
      setSubmittingPost(false);
    }
  }

  async function handleTogglePostVisibility(post: PostDto) {
    setFeedError(null);
    setBusyPostId(post.id);
    try {
      const updated = await apiFetch<PostDto>(`/api/posts/${post.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPublic: !post.isPublic }),
      });
      setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } catch (err) {
      setFeedError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível alterar a visibilidade do post.',
      );
    } finally {
      setBusyPostId(null);
    }
  }

  async function handleDeletePost(post: PostDto) {
    setFeedError(null);
    setBusyPostId(post.id);
    try {
      await apiFetch<{ ok: boolean }>(`/api/posts/${post.id}`, {
        method: 'DELETE',
      });
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
    } catch (err) {
      setFeedError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir o post.',
      );
    } finally {
      setBusyPostId(null);
    }
  }

  async function handleToggleLike(postId: string) {
    if (pendingLikes[postId]) {
      return;
    }
    const previousPost = posts.find((p) => p.id === postId);
    if (!previousPost) {
      return;
    }

    setFeedError(null);
    const optimisticLiked = !previousPost.likedByMe;
    const optimisticCount = Math.max(
      0,
      previousPost.likeCount + (optimisticLiked ? 1 : -1),
    );

    setPendingLikes((prev) => ({ ...prev, [postId]: true }));
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? { ...p, likedByMe: optimisticLiked, likeCount: optimisticCount }
          : p,
      ),
    );

    try {
      const result = await apiFetch<PostLikeResponse>(
        `/api/posts/${postId}/like`,
        { method: 'POST' },
      );
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, likedByMe: result.liked, likeCount: result.likeCount }
            : p,
        ),
      );
    } catch (err) {
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? previousPost : p)),
      );
      setFeedError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar a curtida.',
      );
    } finally {
      setPendingLikes((prev) => {
        const next = { ...prev };
        delete next[postId];
        return next;
      });
    }
  }

  const canSubmitPost =
    !submittingPost &&
    !uploadingMedia &&
    (composerText.trim().length > 0 || composerMedia.length > 0);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <p className="m-0 text-[12px] font-medium tracking-[0.04em] text-[var(--nos-pink-text)] uppercase">
            Espaço privado
          </p>
          <h1 className="font-display m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
            Olá, {user?.displayName ?? 'você'}
          </h1>
        </div>

        {profiles.length > 0 ? (
          <div
            aria-label="Avatares do casal"
            className="flex items-center gap-3 rounded-[16px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] px-3.5 py-2.5"
          >
            {profiles.map((profile) => (
              <div key={profile.username} className="flex items-center gap-2">
                <FramedAvatar
                  displayName={profile.displayName}
                  avatarUrl={profile.avatarUrl}
                  frame={profile.activeFrame}
                  size={40}
                />
                <span className="hidden text-[13px] font-medium text-[var(--nos-ink-primary)] sm:inline">
                  {profile.displayName}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </header>

      <nav aria-label="Atalhos rápidos" className="grid grid-cols-4 gap-2">
        {QUICK_LINKS.map(({ label, to, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] px-2 text-[13px] font-medium text-[var(--nos-ink-secondary)] transition-colors hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)]"
          >
            <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>{label}</span>
          </Link>
        ))}
      </nav>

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

      {/* Counters manager */}
      <section aria-label="Contadores do casal" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display m-0 text-[20px] font-semibold tracking-[-0.015em] text-[var(--nos-ink-primary)]">
            Contadores
          </h2>
          <button
            type="button"
            onClick={openCreateCounter}
            className="nos-btn-secondary px-3.5 text-[13px]"
          >
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>Novo contador</span>
          </button>
        </div>

        {counterFormOpen ? (
          <form
            onSubmit={handleSaveCounter}
            className="nos-card flex flex-col gap-4 p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display m-0 text-[16px] font-semibold text-[var(--nos-ink-primary)]">
                {editingCounterId ? 'Editar contador' : 'Novo contador'}
              </h3>
              <button
                type="button"
                onClick={closeCounterForm}
                aria-label="Fechar formulário de contador"
                className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)]"
              >
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="counter-title"
                className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
              >
                Título
              </label>
              <input
                id="counter-title"
                type="text"
                maxLength={80}
                value={counterForm.title}
                onChange={(e) =>
                  setCounterForm((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="Ex: Dias juntos"
                className="nos-input"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="counter-mode"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Modo
                </label>
                <select
                  id="counter-mode"
                  value={counterForm.mode}
                  onChange={(e) =>
                    setCounterForm((prev) => ({
                      ...prev,
                      mode: e.target.value as CounterMode,
                    }))
                  }
                  className="nos-input"
                >
                  <option value="count_up">Crescente (dias juntos)</option>
                  <option value="since_reset">Reiniciável (último encontro)</option>
                  <option value="countdown">Contagem regressiva</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="counter-date"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Data de referência
                </label>
                <DateInputBr
                  id="counter-date"
                  value={counterForm.referenceDate}
                  onChange={(next) =>
                    setCounterForm((prev) => ({
                      ...prev,
                      referenceDate: next,
                    }))
                  }
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2" role="group" aria-label="Cor de destaque">
                {ACCENT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={counterForm.accentColor === opt.value}
                    onClick={() =>
                      setCounterForm((prev) => ({
                        ...prev,
                        accentColor: opt.value,
                      }))
                    }
                    className={[
                      'inline-flex min-h-[44px] items-center gap-2 rounded-[12px] border px-3 text-[13px] font-medium transition-colors',
                      counterForm.accentColor === opt.value
                        ? 'border-[rgba(255,255,255,0.28)] bg-[var(--nos-elevated)] text-[var(--nos-ink-primary)]'
                        : 'border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)]',
                    ].join(' ')}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-2.5 w-2.5 rounded-full ${opt.dotClass}`}
                    />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={counterForm.showInCalendar}
                  onClick={() =>
                    setCounterForm((prev) => ({
                      ...prev,
                      showInCalendar: !prev.showInCalendar,
                    }))
                  }
                  className={[
                    'inline-flex min-h-[44px] items-center gap-2 rounded-[12px] border px-3.5 text-[13px] font-medium transition-colors',
                    counterForm.showInCalendar
                      ? 'border-[rgba(255,77,148,0.36)] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]'
                      : 'border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)]',
                  ].join(' ')}
                >
                  <CalendarDays size={15} strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {counterForm.showInCalendar
                      ? 'Mostrar no calendário'
                      : 'Oculto no calendário'}
                  </span>
                </button>

                <button
                  type="button"
                  aria-pressed={counterForm.isPublic}
                  onClick={() =>
                    setCounterForm((prev) => ({
                      ...prev,
                      isPublic: !prev.isPublic,
                    }))
                  }
                  className={[
                    'inline-flex min-h-[44px] items-center gap-2 rounded-[12px] border px-3.5 text-[13px] font-medium transition-colors',
                    counterForm.isPublic
                      ? 'border-[rgba(56,189,248,0.36)] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]'
                      : 'border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)]',
                  ].join(' ')}
                >
                  {counterForm.isPublic ? (
                    <Globe size={15} strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Lock size={15} strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>{counterForm.isPublic ? 'Público na vitrine' : 'Apenas privado'}</span>
                </button>
              </div>
            </div>

            {counterError ? (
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
                <span>{counterError}</span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border-subtle)] pt-3">
              {editingCounterId ? (
                confirmingDeleteCounter ? (
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] text-[var(--nos-ink-secondary)]">
                      Excluir?
                    </span>
                    <button
                      type="button"
                      onClick={() => setConfirmingDeleteCounter(false)}
                      className="nos-btn-secondary px-3 text-[13px]"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCounter()}
                      disabled={savingCounter}
                      className="min-h-[44px] rounded-[12px] bg-[var(--nos-ink-primary)] px-3.5 text-[13px] font-semibold text-[var(--nos-canvas)] disabled:opacity-45"
                    >
                      Confirmar
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmingDeleteCounter(true)}
                    className="nos-btn-secondary px-3.5 text-[13px]"
                  >
                    Excluir contador
                  </button>
                )
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeCounterForm}
                  className="nos-btn-secondary px-4 text-[14px]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingCounter}
                  className="nos-btn-primary"
                >
                  {savingCounter
                    ? 'Salvando...'
                    : editingCounterId
                      ? 'Salvar contador'
                      : 'Criar contador'}
                </button>
              </div>
            </div>
          </form>
        ) : null}

        {!counterFormOpen && counterError ? (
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
            <span>{counterError}</span>
          </div>
        ) : null}

        {loading ? (
          <div className="nos-card p-5 text-[14px] text-[var(--nos-ink-secondary)]">
            Carregando contadores...
          </div>
        ) : loadError && counters.length === 0 ? null : (
          <CounterStrip
            counters={counters}
            onReset={(c) => void handleResetCounter(c)}
            onEdit={openEditCounter}
            busyCounterId={busyCounterId}
            emptyMessage="Crie o primeiro contador do casal para acompanhar dias especiais."
          />
        )}
      </section>

      <QuickPushBar />

      {/* Post composer */}
      <section aria-label="Novo post" className="nos-card p-4 sm:p-5">
        <form onSubmit={handlePublishPost} className="flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <FramedAvatar
              displayName={user?.displayName ?? 'Nós'}
              avatarUrl={currentUserProfile?.avatarUrl ?? null}
              frame={currentUserProfile?.activeFrame ?? null}
              size={42}
            />
            <div className="min-w-0 flex-1">
              <textarea
                aria-label="Texto do post"
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                placeholder="Escreva uma memória para nós..."
                maxLength={2000}
                rows={3}
                className="nos-input min-h-[88px] resize-y"
              />
            </div>
          </div>

          {composerMedia.length > 0 ? (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {composerMedia.map((item) => (
                <div
                  key={item.id}
                  className="relative overflow-hidden rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)]"
                >
                  <img
                    src={item.url}
                    alt="Prévia da foto"
                    className="aspect-square w-full object-cover"
                  />
                  <button
                    type="button"
                    aria-label="Remover foto"
                    onClick={() =>
                      setComposerMedia((prev) =>
                        prev.filter((m) => m.id !== item.id),
                      )
                    }
                    className="absolute top-1 right-1 inline-flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.2)] bg-[rgba(5,5,7,0.82)] text-[var(--nos-ink-primary)]"
                  >
                    <X size={16} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {composerError ? (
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
              <span>{composerError}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border-subtle)] pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={(e) => void handleSelectPhotos(e)}
                className="sr-only"
                aria-label="Selecionar fotos para o post"
              />
              <button
                type="button"
                disabled={uploadingMedia || composerMedia.length >= MAX_POST_PHOTOS}
                onClick={() => fileInputRef.current?.click()}
                className="nos-btn-secondary px-3 text-[13px]"
              >
                <ImagePlus size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>{uploadingMedia ? 'Enviando...' : 'Fotos'}</span>
              </button>

              <button
                type="button"
                aria-pressed={composerPublic}
                onClick={() => setComposerPublic((prev) => !prev)}
                className={[
                  'inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border px-3 text-[13px] font-medium transition-colors',
                  composerPublic
                    ? 'border-[rgba(56,189,248,0.36)] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]'
                    : 'border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)]',
                ].join(' ')}
              >
                {composerPublic ? (
                  <Globe size={15} strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Lock size={15} strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>{composerPublic ? 'Público' : 'Privado'}</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={!canSubmitPost}
              className="nos-btn-primary"
            >
              {submittingPost ? 'Publicando...' : 'Publicar'}
            </button>
          </div>
        </form>
      </section>

      {/* Feed + filters */}
      <section aria-label="Feed do casal" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display m-0 text-[20px] font-semibold tracking-[-0.015em] text-[var(--nos-ink-primary)]">
            Feed
          </h2>

          <div
            role="group"
            aria-label="Filtrar posts"
            className="inline-flex rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] p-1"
          >
            {(
              [
                { value: 'all', label: 'Todos' },
                { value: 'public', label: 'Públicos' },
                { value: 'private', label: 'Privados' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={filter === opt.value}
                onClick={() => setFilter(opt.value)}
                className={[
                  'min-h-[44px] rounded-[9px] px-3 text-[13px] font-medium transition-colors',
                  filter === opt.value
                    ? 'bg-[var(--nos-elevated)] text-[var(--nos-pink-text)]'
                    : 'text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
                ].join(' ')}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {feedError ? (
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
            <span>{feedError}</span>
          </div>
        ) : null}

        {loading ? (
          <div className="nos-card p-6 text-[14px] text-[var(--nos-ink-secondary)]">
            Carregando feed...
          </div>
        ) : loadError && posts.length === 0 ? null : filteredPosts.length > 0 ? (
          filteredPosts.map((post) => (
            <PostCard
              key={post.id}
              variant="private"
              post={post}
              authorProfile={profileByUsername.get(post.author.username) ?? null}
              onToggleLike={(id) => void handleToggleLike(id)}
              likePending={Boolean(pendingLikes[post.id])}
              onToggleVisibility={(p) => void handleTogglePostVisibility(p)}
              onDelete={(p) => void handleDeletePost(p)}
              busy={busyPostId === post.id}
              onOpenPhoto={(photos, index) => setLightbox({ photos, index })}
            />
          ))
        ) : (
          <div className="nos-card p-6 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
            {filter === 'public'
              ? 'Nenhum post público encontrado.'
              : filter === 'private'
                ? 'Nenhum post privado encontrado.'
                : 'Ainda não há posts no feed. Publique a primeira memória acima.'}
          </div>
        )}
      </section>

      {lightbox ? (
        <PhotoLightbox
          photos={lightbox.photos}
          initialIndex={lightbox.index}
          onClose={() => setLightbox(null)}
        />
      ) : null}
    </div>
  );
}
