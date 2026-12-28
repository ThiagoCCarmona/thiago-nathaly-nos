import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export interface LightboxPhoto {
  id: string;
  url: string;
  alt?: string;
}

export interface PhotoLightboxProps {
  photos: readonly LightboxPhoto[];
  initialIndex: number;
  onClose: () => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Full-screen OLED modal lightbox with backdrop dismiss, Escape/Arrow navigation,
 * Tab focus trap, focus restoration, and body scroll lock.
 */
export function PhotoLightbox({
  photos,
  initialIndex,
  onClose,
}: PhotoLightboxProps) {
  const safeInitial = Math.min(
    Math.max(0, initialIndex),
    Math.max(0, photos.length - 1),
  );
  const [index, setIndex] = useState(safeInitial);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setIndex(safeInitial);
  }, [safeInitial]);

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === 'Tab') {
        const dialog = dialogRef.current;
        if (!dialog) {
          return;
        }
        const focusables = Array.from(
          dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        );
        if (focusables.length === 0) {
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) {
          return;
        }
        const active = document.activeElement as HTMLElement | null;

        if (event.shiftKey) {
          if (!active || !dialog.contains(active) || active === first) {
            event.preventDefault();
            last.focus();
          }
        } else if (!active || !dialog.contains(active) || active === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }

      if (photos.length <= 1) {
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setIndex((prev) => (prev - 1 + photos.length) % photos.length);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setIndex((prev) => (prev + 1) % photos.length);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, photos.length]);

  const current = photos[index];
  if (!current) {
    return null;
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Visualizador de fotos"
      onClick={onClose}
      className="safe-top safe-bottom safe-x fixed inset-0 z-50 flex min-h-[100dvh] flex-col items-center justify-between bg-[rgba(5,5,7,0.96)]"
    >
      <div className="flex w-full max-w-[960px] items-center justify-between gap-4 py-2">
        <span
          onClick={(e) => e.stopPropagation()}
          className="tabular-nums-nos rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--nos-ink-secondary)]"
        >
          {index + 1} / {photos.length}
        </span>

        <button
          ref={closeButtonRef}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          aria-label="Fechar foto"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-primary)] transition-colors hover:border-[rgba(255,255,255,0.24)]"
        >
          <X size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      <div className="relative flex w-full max-w-[960px] flex-1 items-center justify-center py-4">
        {photos.length > 1 ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIndex((prev) => (prev - 1 + photos.length) % photos.length);
            }}
            aria-label="Foto anterior"
            className="absolute left-0 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--nos-border-subtle)] bg-[rgba(24,24,34,0.9)] text-[var(--nos-ink-primary)] transition-colors hover:border-[rgba(255,255,255,0.24)]"
          >
            <ChevronLeft size={22} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}

        <img
          src={current.url}
          alt={current.alt ?? `Foto ${index + 1} de ${photos.length}`}
          onClick={(e) => e.stopPropagation()}
          className="max-h-[76dvh] max-w-full rounded-[14px] object-contain"
        />

        {photos.length > 1 ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIndex((prev) => (prev + 1) % photos.length);
            }}
            aria-label="Próxima foto"
            className="absolute right-0 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--nos-border-subtle)] bg-[rgba(24,24,34,0.9)] text-[var(--nos-ink-primary)] transition-colors hover:border-[rgba(255,255,255,0.24)]"
          >
            <ChevronRight size={22} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}
