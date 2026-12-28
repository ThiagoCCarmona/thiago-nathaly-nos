import {
  APP_DOMAIN,
  type PostLikeResponse,
  type PublicShowcaseDto,
} from '@nos/shared';
import {
  AlertCircle,
  Camera,
  Clock,
  Heart,
  Lock,
  MapPin,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { Link } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';
import { CounterStrip } from '../components/CounterStrip';
import {
  PhotoLightbox,
  type LightboxPhoto,
} from '../components/PhotoLightbox';
import { PostCard } from '../components/PostCard';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';

type ShowcaseTab = 'posts' | 'timeline';

function formatIsoDatePtBr(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) {
    return isoDate;
  }
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function PublicHomePage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<ShowcaseTab>('posts');
  const [showcase, setShowcase] = useState<PublicShowcaseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [likeError, setLikeError] = useState<string | null>(null);
  const [pendingLikes, setPendingLikes] = useState<Record<string, boolean>>({});
  const [lightbox, setLightbox] = useState<{
    photos: readonly LightboxPhoto[];
    index: number;
  } | null>(null);

  const postsTabRef = useRef<HTMLButtonElement | null>(null);
  const timelineTabRef = useRef<HTMLButtonElement | null>(null);

  const loadShowcase = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<PublicShowcaseDto>('/api/public/showcase', {
        method: 'GET',
      });
      setShowcase(data);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Não foi possível carregar a vitrine agora.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadShowcase();
  }, [loadShowcase]);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const nextTab: ShowcaseTab = activeTab === 'posts' ? 'timeline' : 'posts';
      setActiveTab(nextTab);
      if (nextTab === 'posts') {
        postsTabRef.current?.focus();
      } else {
        timelineTabRef.current?.focus();
      }
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveTab('posts');
      postsTabRef.current?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveTab('timeline');
      timelineTabRef.current?.focus();
    }
  }

  async function handleToggleLike(postId: string) {
    if (!showcase || pendingLikes[postId]) {
      return;
    }

    const previousPost = showcase.posts.find((p) => p.id === postId);
    if (!previousPost) {
      return;
    }

    setLikeError(null);
    const optimisticLiked = !previousPost.likedByMe;
    const optimisticCount = Math.max(
      0,
      previousPost.likeCount + (optimisticLiked ? 1 : -1),
    );

    setPendingLikes((prev) => ({ ...prev, [postId]: true }));
    setShowcase((prev) =>
      prev
        ? {
            ...prev,
            posts: prev.posts.map((p) =>
              p.id === postId
                ? { ...p, likedByMe: optimisticLiked, likeCount: optimisticCount }
                : p,
            ),
          }
        : prev,
    );

    try {
      const result = await apiFetch<PostLikeResponse>(
        `/api/posts/${postId}/like`,
        { method: 'POST' },
      );
      setShowcase((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((p) =>
                p.id === postId
                  ? {
                      ...p,
                      likedByMe: result.liked,
                      likeCount: result.likeCount,
                    }
                  : p,
              ),
            }
          : prev,
      );
    } catch (err) {
      setShowcase((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((p) =>
                p.id === postId ? previousPost : p,
              ),
            }
          : prev,
      );
      if (err instanceof ApiError) {
        setLikeError(err.message);
      } else {
        setLikeError('Não foi possível registrar sua curtida agora.');
      }
    } finally {
      setPendingLikes((prev) => {
        const next = { ...prev };
        delete next[postId];
        return next;
      });
    }
  }

  const coverUrl = showcase?.publicCoverUrl ?? null;
  const subtitle =
    showcase?.publicSubtitle?.trim() ||
    'Nossa história, em capítulos calmos. Aqui ficam apenas os momentos públicos que escolhemos compartilhar.';

  return (
    <div className="min-h-[100dvh] bg-[var(--nos-canvas)] text-[var(--nos-ink-primary)]">
      <header className="nav-glass safe-top safe-x sticky top-0 z-30 border-b border-[var(--nos-border-subtle)] pb-3">
        <div className="mx-auto flex max-w-[720px] items-center justify-between gap-4">
          <BrandMark size={30} showWordmark />
          <Link
            to={user ? '/app' : '/login'}
            className="nos-btn-secondary px-4 text-[14px]"
          >
            {user ? 'Abrir app' : 'Entrar'}
          </Link>
        </div>
      </header>

      <main className="safe-x mx-auto flex max-w-[720px] flex-col gap-6 pt-6 pb-[max(40px,env(safe-area-inset-bottom))] md:pt-10">
        {/* Dedicated public couple cover — initials/names or dedicated cover photo only, never private avatars */}
        <section
          aria-label="Capa pública do casal"
          className="relative overflow-hidden rounded-[22px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)]"
        >
          {coverUrl ? (
            <div className="relative">
              <img
                src={coverUrl}
                alt="Capa pública de Thiago e Nathaly"
                className="block h-56 w-full object-cover sm:h-72"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(5,5,7,0.10) 0%, rgba(16,16,21,0.92) 96%)',
                }}
              />
              <div className="relative -mt-20 flex flex-col gap-3 px-6 pb-7 sm:px-8 sm:pb-8">
                <div className="inline-flex w-fit items-center gap-2 rounded-full border border-[var(--nos-border-subtle)] bg-[rgba(5,5,7,0.78)] px-3 py-1 text-[12px] font-medium text-[var(--nos-pink-text)]">
                  <Heart size={13} strokeWidth={2} aria-hidden="true" />
                  <span>Vitrine pública</span>
                </div>
                <h1 className="font-display m-0 text-[32px] font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--nos-ink-primary)] sm:text-[40px]">
                  Thiago &amp; Nathaly
                </h1>
                <p className="m-0 max-w-[46ch] text-[16px] leading-[1.55] text-[var(--nos-ink-secondary)]">
                  {subtitle}
                </p>
              </div>
            </div>
          ) : (
            <div className="relative px-6 py-10 sm:px-8 sm:py-12">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full"
                style={{
                  background:
                    'radial-gradient(circle, rgba(255, 77, 148, 0.14) 0%, rgba(255, 77, 148, 0) 70%)',
                }}
              />

              <div className="relative flex flex-col gap-6">
                <div className="inline-flex w-fit items-center gap-2 rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3 py-1 text-[12px] font-medium text-[var(--nos-pink-text)]">
                  <Heart size={13} strokeWidth={2} aria-hidden="true" />
                  <span>Vitrine pública</span>
                </div>

                <div className="flex flex-col gap-3">
                  <div className="flex items-center gap-3 text-[13px] font-medium tracking-[0.06em] text-[var(--nos-ink-secondary)] uppercase">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] font-display text-[14px] font-semibold text-[var(--nos-ink-primary)]">
                      T
                    </span>
                    <span
                      aria-hidden="true"
                      className="font-display text-[18px] font-semibold text-[var(--nos-pink-text)]"
                    >
                      +
                    </span>
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] font-display text-[14px] font-semibold text-[var(--nos-ink-primary)]">
                      N
                    </span>
                  </div>

                  <h1 className="font-display m-0 text-[32px] font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--nos-ink-primary)] sm:text-[40px]">
                    Thiago &amp; Nathaly
                  </h1>
                  <p className="m-0 max-w-[46ch] text-[16px] leading-[1.55] text-[var(--nos-ink-secondary)]">
                    {subtitle}
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>

        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-4 py-3 text-[14px] text-[var(--nos-ink-primary)]"
          >
            <span className="flex items-center gap-2.5">
              <AlertCircle
                size={18}
                strokeWidth={1.75}
                aria-hidden="true"
                className="shrink-0 text-[var(--nos-ink-primary)]"
              />
              <span>{error}</span>
            </span>
            <button
              type="button"
              onClick={() => void loadShowcase()}
              className="nos-btn-secondary px-3 text-[13px]"
            >
              Tentar novamente
            </button>
          </div>
        ) : null}

        {/* Public counters */}
        {loading ? (
          <section
            aria-label="Carregando contadores públicos"
            className="grid grid-cols-2 gap-3 sm:grid-cols-3"
          >
            {[0, 1, 2].map((slot) => (
              <div
                key={slot}
                className="nos-card flex h-[112px] flex-col justify-between p-3 sm:p-4"
              >
                <div className="h-7 w-7 rounded-[8px] bg-[var(--nos-elevated)]" />
                <div className="h-6 w-20 rounded-[6px] bg-[var(--nos-elevated)]" />
              </div>
            ))}
          </section>
        ) : showcase && showcase.counters.length > 0 ? (
          <section aria-label="Contadores públicos">
            <CounterStrip counters={showcase.counters} />
          </section>
        ) : null}

        {/* Switchable Posts / Linha do Tempo */}
        <section aria-label="Galeria pública" className="flex flex-col gap-4">
          <div
            role="tablist"
            aria-label="Visualização da vitrine"
            className="grid grid-cols-2 gap-1 rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] p-1"
          >
            <button
              ref={postsTabRef}
              id="tab-public-posts"
              type="button"
              role="tab"
              aria-selected={activeTab === 'posts'}
              aria-controls="panel-public-posts"
              tabIndex={activeTab === 'posts' ? 0 : -1}
              onClick={() => setActiveTab('posts')}
              onKeyDown={handleTabKeyDown}
              className={[
                'min-h-[44px] rounded-[10px] px-4 text-[14px] font-medium transition-colors duration-150',
                activeTab === 'posts'
                  ? 'bg-[var(--nos-elevated)] text-[var(--nos-pink-text)]'
                  : 'text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
              ].join(' ')}
            >
              Posts
            </button>
            <button
              ref={timelineTabRef}
              id="tab-public-timeline"
              type="button"
              role="tab"
              aria-selected={activeTab === 'timeline'}
              aria-controls="panel-public-timeline"
              tabIndex={activeTab === 'timeline' ? 0 : -1}
              onClick={() => setActiveTab('timeline')}
              onKeyDown={handleTabKeyDown}
              className={[
                'min-h-[44px] rounded-[10px] px-4 text-[14px] font-medium transition-colors duration-150',
                activeTab === 'timeline'
                  ? 'bg-[var(--nos-elevated)] text-[var(--nos-pink-text)]'
                  : 'text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
              ].join(' ')}
            >
              Linha do Tempo
            </button>
          </div>

          {likeError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-3 text-[14px] leading-[1.4] text-[var(--nos-ink-primary)]"
            >
              <AlertCircle
                size={18}
                strokeWidth={1.75}
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
              />
              <span>{likeError}</span>
            </div>
          ) : null}

          <div
            id="panel-public-posts"
            role="tabpanel"
            aria-labelledby="tab-public-posts"
            tabIndex={0}
            hidden={activeTab !== 'posts'}
            className={
              activeTab === 'posts'
                ? 'flex flex-col gap-4 focus-visible:outline-none'
                : 'hidden'
            }
          >
            {loading ? (
              <div className="nos-card flex flex-col gap-3 p-6 text-[14px] text-[var(--nos-ink-secondary)]">
                Carregando registros públicos...
              </div>
            ) : error && !showcase ? null : showcase &&
              showcase.posts.length > 0 ? (
              showcase.posts.map((post) => (
                <PostCard
                  key={post.id}
                  variant="public"
                  post={post}
                  onToggleLike={(id) => void handleToggleLike(id)}
                  likePending={Boolean(pendingLikes[post.id])}
                  onOpenPhoto={(photos, index) => setLightbox({ photos, index })}
                />
              ))
            ) : (
              <div className="nos-card flex flex-col items-start gap-3 p-6">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]">
                  <Camera size={20} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <h2 className="font-display m-0 text-[18px] font-semibold tracking-[-0.01em] text-[var(--nos-ink-primary)]">
                  Nenhum post público ainda
                </h2>
                <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
                  Quando publicarmos o primeiro registro aberto, ele aparecerá
                  aqui com curtidas livres sem precisar de conta.
                </p>
              </div>
            )}
          </div>

          <div
            id="panel-public-timeline"
            role="tabpanel"
            aria-labelledby="tab-public-timeline"
            tabIndex={0}
            hidden={activeTab !== 'timeline'}
            className={
              activeTab === 'timeline'
                ? 'flex flex-col gap-4 focus-visible:outline-none'
                : 'hidden'
            }
          >
            {loading ? (
              <div className="nos-card flex flex-col gap-3 p-6 text-[14px] text-[var(--nos-ink-secondary)]">
                Carregando linha do tempo pública...
              </div>
            ) : error && !showcase ? null : showcase &&
              showcase.timeline.length > 0 ? (
              <ol className="m-0 flex list-none flex-col gap-4 p-0">
                {showcase.timeline.map((item) => {
                  const photos: LightboxPhoto[] = item.media.map((m, idx) => ({
                    id: m.id,
                    url: m.url,
                    alt: `Foto ${idx + 1} de ${item.title}`,
                  }));
                  return (
                    <li
                      key={item.id}
                      className="nos-card flex flex-col gap-3 p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="tabular-nums-nos inline-flex items-center rounded-full bg-[var(--nos-blue-soft)] px-2.5 py-1 text-[12px] font-medium text-[var(--nos-blue-text)]">
                          {formatIsoDatePtBr(item.eventDate)}
                        </span>
                        <span className="text-[12px] text-[var(--nos-ink-secondary)]">
                          Por {item.authorDisplayName}
                        </span>
                      </div>

                      <h2 className="font-display m-0 text-[18px] font-semibold tracking-[-0.01em] text-[var(--nos-ink-primary)]">
                        {item.title}
                      </h2>

                      {item.description ? (
                        <p className="m-0 whitespace-pre-wrap text-[14px] leading-[1.55] text-[var(--nos-ink-secondary)]">
                          {item.description}
                        </p>
                      ) : null}

                      {item.locationName ? (
                        <p className="m-0 inline-flex items-center gap-1.5 text-[13px] text-[var(--nos-blue-text)]">
                          <MapPin
                            size={14}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>{item.locationName}</span>
                        </p>
                      ) : null}

                      {photos.length > 0 ? (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          {photos.map((photo, idx) => (
                            <button
                              key={photo.id}
                              type="button"
                              onClick={() => setLightbox({ photos, index: idx })}
                              aria-label={`Ampliar foto ${idx + 1} de ${item.title}`}
                              className="overflow-hidden rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-0"
                            >
                              <img
                                src={photo.url}
                                alt={photo.alt}
                                className="aspect-square w-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <div className="nos-card flex flex-col items-start gap-3 p-6">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]">
                  <Clock size={20} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <h2 className="font-display m-0 text-[18px] font-semibold tracking-[-0.01em] text-[var(--nos-ink-primary)]">
                  Linha do tempo em preparo
                </h2>
                <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
                  Nossos marcos públicos serão organizados em ordem cronológica
                  assim que o mural for inaugurado.
                </p>
              </div>
            )}
          </div>
        </section>

        <footer className="mt-4 flex flex-col items-center justify-between gap-2 border-t border-[var(--nos-border-subtle)] pt-6 text-center text-[12px] text-[var(--nos-ink-secondary)] sm:flex-row sm:text-left">
          <span className="tabular-nums-nos">{APP_DOMAIN}</span>
          <span className="inline-flex items-center gap-1.5">
            <Lock size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Área privada exclusiva do casal</span>
          </span>
        </footer>
      </main>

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
