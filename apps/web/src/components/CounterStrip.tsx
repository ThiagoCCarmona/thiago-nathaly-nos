import type { AccentColor, CounterDto, CounterMode } from '@nos/shared';
import {
  CalendarClock,
  Globe,
  Heart,
  Lock,
  Pencil,
  RotateCcw,
} from 'lucide-react';

export interface CounterStripProps {
  counters: readonly CounterDto[];
  onReset?: (counter: CounterDto) => void;
  onEdit?: (counter: CounterDto) => void;
  busyCounterId?: string | null;
  emptyMessage?: string;
}

const ACCENT_STYLES: Record<
  AccentColor,
  {
    borderClass: string;
    textClass: string;
    softBgClass: string;
  }
> = {
  pink: {
    borderClass: 'border-[rgba(255,77,148,0.30)]',
    textClass: 'text-[var(--nos-pink-text)]',
    softBgClass: 'bg-[var(--nos-pink-soft)]',
  },
  blue: {
    borderClass: 'border-[rgba(56,189,248,0.30)]',
    textClass: 'text-[var(--nos-blue-text)]',
    softBgClass: 'bg-[var(--nos-blue-soft)]',
  },
  green: {
    borderClass: 'border-[rgba(52,211,153,0.30)]',
    textClass: 'text-[var(--nos-green-text)]',
    softBgClass: 'bg-[var(--nos-green-soft)]',
  },
};

function CounterIcon({ mode, className }: { mode: CounterMode; className: string }) {
  if (mode === 'countdown') {
    return (
      <CalendarClock
        size={18}
        strokeWidth={1.75}
        aria-hidden="true"
        className={className}
      />
    );
  }
  if (mode === 'since_reset') {
    return (
      <RotateCcw
        size={18}
        strokeWidth={1.75}
        aria-hidden="true"
        className={className}
      />
    );
  }
  return (
    <Heart
      size={18}
      strokeWidth={1.75}
      aria-hidden="true"
      className={className}
    />
  );
}

function formatIsoDatePtBr(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) {
    return isoDate;
  }
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getDayUnit(days: number, mode: CounterMode): string {
  if (mode === 'countdown') {
    return days === 1 ? 'dia restante' : 'dias restantes';
  }
  return days === 1 ? 'dia' : 'dias';
}

/**
 * Responsive counter grid designed for 390px iPhone portrait viewports.
 * 4-digit day counts stay legible without clipping via p-3/sm:p-4 and text-[22px]/sm:text-[30px].
 */
export function CounterStrip({
  counters,
  onReset,
  onEdit,
  busyCounterId = null,
  emptyMessage,
}: CounterStripProps) {
  if (counters.length === 0) {
    if (!emptyMessage) {
      return null;
    }
    return (
      <div className="nos-card p-5 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
        {emptyMessage}
      </div>
    );
  }

  const gridColsClass =
    counters.length === 1
      ? 'grid-cols-1 sm:grid-cols-2'
      : 'grid-cols-2 sm:grid-cols-3';

  return (
    <div className={`grid gap-3 ${gridColsClass}`}>
      {counters.map((counter) => {
        const accent = ACCENT_STYLES[counter.accentColor];
        const isBusy = busyCounterId === counter.id;

        return (
          <article
            key={counter.id}
            className={`nos-card flex min-w-0 flex-col justify-between gap-3 p-3 sm:p-4 ${accent.borderClass}`}
          >
            <div className="flex items-start justify-between gap-2">
              <span
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] ${accent.softBgClass}`}
              >
                <CounterIcon mode={counter.mode} className={accent.textClass} />
              </span>

              <div className="flex items-center gap-1">
                {onEdit ? (
                  <>
                    <span
                      title={counter.isPublic ? 'Público' : 'Privado'}
                      aria-label={counter.isPublic ? 'Público' : 'Privado'}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] ${
                        counter.isPublic
                          ? 'text-[var(--nos-blue-text)]'
                          : 'text-[var(--nos-ink-secondary)]'
                      }`}
                    >
                      {counter.isPublic ? (
                        <Globe size={13} strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <Lock size={13} strokeWidth={1.75} aria-hidden="true" />
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => onEdit(counter)}
                      disabled={isBusy}
                      aria-label={`Editar ${counter.title}`}
                      className="inline-flex h-11 w-11 -my-1.5 -mr-1.5 items-center justify-center rounded-[10px] text-[var(--nos-ink-secondary)] transition-colors hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)] disabled:opacity-45"
                    >
                      <Pencil size={16} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </>
                ) : null}
              </div>
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                <p className="font-display tabular-nums-nos m-0 text-[22px] font-bold leading-none tracking-[-0.03em] text-[var(--nos-ink-primary)] sm:text-[30px]">
                  {counter.days}
                </p>
                <span className={`text-[11px] font-medium ${accent.textClass}`}>
                  {getDayUnit(counter.days, counter.mode)}
                </span>
              </div>

              <h3 className="m-0 mt-2 truncate text-[13px] font-medium leading-[1.35] text-[var(--nos-ink-primary)] sm:text-[14px]">
                {counter.title}
              </h3>

              <p className="tabular-nums-nos m-0 mt-0.5 text-[11px] leading-[1.3] text-[var(--nos-ink-secondary)]">
                {counter.mode === 'countdown' ? 'Em' : 'Desde'}{' '}
                {formatIsoDatePtBr(counter.referenceDate)}
              </p>
            </div>

            {onReset && counter.mode === 'since_reset' ? (
              <button
                type="button"
                onClick={() => onReset(counter)}
                disabled={isBusy}
                className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[12px] border border-[var(--nos-border-subtle)] px-3 text-[12px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 ${accent.softBgClass} ${accent.textClass}`}
              >
                <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
                <span>{isBusy ? 'Zerando...' : 'Nos vimos hoje'}</span>
              </button>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
