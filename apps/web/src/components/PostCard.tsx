import type {
  PartnerAvatarProfile,
  PostDto,
  PublicPostDto,
} from '@nos/shared';
import { Globe, Heart, Lock, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { FramedAvatar } from './FramedAvatar';
import type { LightboxPhoto } from './PhotoLightbox';

export interface PublicPostCardProps {
  variant: 'public';
  post: PublicPostDto;
  onToggleLike: (postId: string) => void;
  likePending?: boolean;
  onOpenPhoto?: (photos: readonly LightboxPhoto[], index: number) => void;
}

export interface PrivatePostCardProps {
  variant: 'private';
  post: PostDto;
  authorProfile?: PartnerAvatarProfile | null;
  onToggleLike: (postId: string) => void;
  likePending?: boolean;
  onToggleVisibility: (post: PostDto) => void;
  onDelete: (post: PostDto) => void;
  busy?: boolean;
  onOpenPhoto?: (photos: readonly LightboxPhoto[], index: number) => void;
}

export type PostCardProps = PublicPostCardProps | PrivatePostCardProps;

function formatTimestampPtBr(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function getInitial(displayName: string): string {
  const trimmed = displayName.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 1).toUpperCase() : 'N';
}

/**
 * Renders a feed post in either strictly public mode (initials only, zero private avatars)
 * or authenticated couple mode (FramedAvatar, visibility toggle, and inline delete confirm).
 */
export function PostCard(props: PostCardProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const isPrivate = props.variant === 'private';
  const post = props.post;
  const authorDisplayName =
    props.variant === 'public'
      ? props.post.authorDisplayName
      : props.post.author.displayName;
  const photos: LightboxPhoto[] = post.media.map((m, idx) => ({
    id: m.id,
    url: m.url,
    alt: `Foto ${idx + 1} do post de ${authorDisplayName}`,
  }));

  return (
    <article className="nos-card flex flex-col gap-4 p-4 sm:p-5">
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {props.variant === 'private' ? (
            <FramedAvatar
              displayName={authorDisplayName}
              avatarUrl={props.authorProfile?.avatarUrl ?? null}
              frame={props.authorProfile?.activeFrame ?? null}
              size={42}
            />
          ) : (
            <span
              aria-hidden="true"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] font-display text-[14px] font-semibold text-[var(--nos-ink-primary)]"
            >
              {getInitial(authorDisplayName)}
            </span>
          )}

          <div className="min-w-0">
            <p className="m-0 truncate text-[15px] font-semibold leading-tight text-[var(--nos-ink-primary)]">
              {authorDisplayName}
            </p>
            <time
              dateTime={post.createdAt}
              className="tabular-nums-nos m-0 mt-1 block text-[12px] leading-tight text-[var(--nos-ink-secondary)]"
            >
              {formatTimestampPtBr(post.createdAt)}
            </time>
          </div>
        </div>

        {isPrivate ? (
          <span
            className={
              props.post.isPublic
                ? 'inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--nos-blue-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-blue-text)]'
                : 'inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-ink-secondary)]'
            }
          >
            {props.post.isPublic ? (
              <Globe size={12} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Lock size={12} strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{props.post.isPublic ? 'Público' : 'Privado'}</span>
          </span>
        ) : null}
      </header>

      {post.content.trim().length > 0 ? (
        <p className="m-0 whitespace-pre-wrap text-[15px] leading-[1.55] text-[var(--nos-ink-primary)]">
          {post.content}
        </p>
      ) : null}

      {photos.length > 0 ? (
        <div
          className={
            photos.length === 1 ? 'grid grid-cols-1' : 'grid grid-cols-2 gap-2'
          }
        >
          {photos.map((photo, idx) => (
            <button
              key={photo.id}
              type="button"
              onClick={() => props.onOpenPhoto?.(photos, idx)}
              aria-label={`Ampliar foto ${idx + 1} de ${authorDisplayName}`}
              className="group relative block w-full overflow-hidden rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-0 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nos-pink-text)]"
            >
              <img
                src={photo.url}
                alt={photo.alt}
                className={
                  photos.length === 1
                    ? 'max-h-[420px] w-full object-cover transition-transform duration-200 group-hover:scale-[1.01]'
                    : 'aspect-square w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]'
                }
              />
            </button>
          ))}
        </div>
      ) : null}

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border-subtle)] pt-3">
        <button
          type="button"
          onClick={() => props.onToggleLike(post.id)}
          disabled={props.likePending}
          aria-pressed={post.likedByMe}
          aria-label={
            post.likedByMe
              ? `Descurtir post de ${authorDisplayName}`
              : `Curtir post de ${authorDisplayName}`
          }
          className={[
            'inline-flex min-h-[44px] min-w-[44px] items-center gap-2 rounded-[12px] px-3 text-[13px] font-medium transition-colors duration-150 disabled:opacity-50',
            post.likedByMe
              ? 'bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]'
              : 'border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
          ].join(' ')}
        >
          <Heart
            size={16}
            strokeWidth={1.75}
            fill={post.likedByMe ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
          <span className="tabular-nums-nos">{post.likeCount}</span>
        </button>

        {props.variant === 'private' ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => props.onToggleVisibility(props.post)}
              disabled={props.busy}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] px-3 text-[12px] font-medium text-[var(--nos-ink-primary)] transition-colors hover:border-[rgba(255,255,255,0.22)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {props.post.isPublic ? (
                <>
                  <Lock size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Tornar privado</span>
                </>
              ) : (
                <>
                  <Globe size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Tornar público</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setConfirmingDelete((prev) => !prev)}
              disabled={props.busy}
              aria-label="Excluir post"
              className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)] transition-colors hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </footer>

      {props.variant === 'private' && confirmingDelete ? (
        <div
          role="group"
          aria-label="Confirmar exclusão do post"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] text-[var(--nos-ink-primary)]"
        >
          <span>Excluir este post permanentemente?</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              className="min-h-[44px] rounded-[10px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3 text-[12px] font-medium text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmingDelete(false);
                props.onDelete(props.post);
              }}
              disabled={props.busy}
              className="min-h-[44px] rounded-[10px] bg-[var(--nos-ink-primary)] px-3 text-[12px] font-semibold text-[var(--nos-canvas)] disabled:opacity-45"
            >
              Confirmar
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
