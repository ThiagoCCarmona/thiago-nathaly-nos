import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useState } from 'react';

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

/**
 * Full-screen OLED modal lightbox with keyboard navigation (Escape, ArrowLeft, ArrowRight).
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

  useEffect(() => {
    setIndex(safeInitial);
  }, [safeInitial]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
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
      role="dialog"
      aria-modal="true"
      aria-label="Visualizador de fotos"
      onClick={onClose}
      className="safe-top safe-bottom safe-x fixed inset-0 z-50 flex min-h-[100dvh] flex-col items-center justify-between bg-[rgba(5,5,7,0.96)]"
    >
      <div
        className="flex w-full max-w-[960px] items-center justify-between gap-4 py-2"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="tabular-nums-nos rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--nos-ink-secondary)]">
          {index + 1} / {photos.length}
        </span>

        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar foto"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-primary)] transition-colors hover:border-[rgba(255,255,255,0.24)]"
        >
          <X size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      <div
        className="relative flex w-full max-w-[960px] flex-1 items-center justify-center py-4"
        onClick={(e) => e.stopPropagation()}
      >
        {photos.length > 1 ? (
          <button
            type="button"
            onClick={() =>
              setIndex((prev) => (prev - 1 + photos.length) % photos.length)
            }
            aria-label="Foto anterior"
            className="absolute left-0 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--nos-border-subtle)] bg-[rgba(24,24,34,0.9)] text-[var(--nos-ink-primary)] transition-colors hover:border-[rgba(255,255,255,0.24)]"
          >
            <ChevronLeft size={22} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}

        <img
          src={current.url}
          alt={current.alt ?? `Foto ${index + 1} de ${photos.length}`}
          className="max-h-[76dvh] max-w-full rounded-[14px] object-contain"
        />

        {photos.length > 1 ? (
          <button
            type="button"
            onClick={() => setIndex((prev) => (prev + 1) % photos.length)}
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
