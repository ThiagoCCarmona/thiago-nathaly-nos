import { isSafeHttpUrl, type BudgetTier, type IdeaDto } from '@nos/shared';
import {
  AlertCircle,
  CalendarPlus,
  Dices,
  ExternalLink,
  MapPin,
  RefreshCw,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, apiFetch } from '../lib/api';

type RandomizerCategoryChoice = 'both' | 'date' | 'food';

interface RandomizeResponse {
  selected: IdeaDto | null;
  poolCount: number;
}

interface IdeasRandomizerPanelProps {
  onClose: () => void;
}

function resolveCategories(choice: RandomizerCategoryChoice): ('date' | 'food')[] {
  if (choice === 'date') return ['date'];
  if (choice === 'food') return ['food'];
  return ['date', 'food'];
}

export function IdeasRandomizerPanel({ onClose }: IdeasRandomizerPanelProps) {
  const [categoryChoice, setCategoryChoice] =
    useState<RandomizerCategoryChoice>('both');
  const [budgetTier, setBudgetTier] = useState<BudgetTier | ''>('');
  const [onlyPending, setOnlyPending] = useState(true);
  const [drawing, setDrawing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RandomizeResponse | null>(null);
  const [revealKey, setRevealKey] = useState(0);

  async function runDraw(excludeId?: string) {
    setError(null);
    setDrawing(true);
    try {
      const payload: {
        categories: ('date' | 'food')[];
        budgetTier?: BudgetTier;
        onlyPending: boolean;
        excludeId?: string;
      } = {
        categories: resolveCategories(categoryChoice),
        onlyPending,
      };
      if (budgetTier) {
        payload.budgetTier = budgetTier;
      }
      if (excludeId) {
        payload.excludeId = excludeId;
      }
      const data = await apiFetch<RandomizeResponse>('/api/ideas/randomize', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setResult(data);
      setRevealKey((prev) => prev + 1);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível sortear uma ideia agora.',
      );
    } finally {
      setDrawing(false);
    }
  }

  const selected = result?.selected ?? null;
  const safeUrl =
    selected?.url && isSafeHttpUrl(selected.url) ? selected.url : null;

  return (
    <section
      aria-label="Sorteador: O que vamos fazer hoje?"
      className="nos-card flex flex-col gap-4 border-[rgba(56,189,248,0.28)] bg-[var(--nos-elevated)] p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <div className="inline-flex items-center gap-1.5 text-[12px] font-medium tracking-[0.04em] text-[var(--nos-blue-text)] uppercase">
            <Dices size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Sorteador</span>
          </div>
          <h3 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
            O que vamos fazer hoje?
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar sorteador"
          className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-surface)] hover:text-[var(--nos-ink-primary)]"
        >
          <X size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-[var(--nos-ink-primary)]">
            Categoria
          </span>
          <div
            role="group"
            aria-label="Categoria do sorteio"
            className="inline-flex rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-1"
          >
            {(
              [
                { value: 'both', label: 'Ambos' },
                { value: 'date', label: 'Dates' },
                { value: 'food', label: 'Lugares' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={categoryChoice === opt.value}
                onClick={() => setCategoryChoice(opt.value)}
                className={[
                  'min-h-[44px] flex-1 rounded-[9px] px-2.5 text-[13px] font-medium transition-colors motion-reduce:transition-none',
                  categoryChoice === opt.value
                    ? 'bg-[var(--nos-elevated)] text-[var(--nos-blue-text)]'
                    : 'text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
                ].join(' ')}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="randomizer-budget"
            className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
          >
            Orçamento
          </label>
          <select
            id="randomizer-budget"
            value={budgetTier}
            onChange={(e) => setBudgetTier(e.target.value as BudgetTier | '')}
            className="nos-input"
          >
            <option value="">Qualquer orçamento</option>
            <option value="$">$ — Econômico</option>
            <option value="$$">$$ — Moderado</option>
            <option value="$$$">$$$ — Especial</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          aria-pressed={onlyPending}
          onClick={() => setOnlyPending((prev) => !prev)}
          className={[
            'inline-flex min-h-[44px] items-center gap-2 rounded-[12px] border px-3 text-[13px] font-medium transition-colors motion-reduce:transition-none',
            onlyPending
              ? 'border-[rgba(56,189,248,0.36)] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]'
              : 'border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)]',
          ].join(' ')}
        >
          <span>{onlyPending ? 'Apenas pendentes' : 'Incluir já feitos'}</span>
        </button>

        <button
          type="button"
          disabled={drawing}
          onClick={() => void runDraw()}
          className="nos-btn-primary"
        >
          <Dices
            size={18}
            strokeWidth={2}
            aria-hidden="true"
            className={
              drawing
                ? 'transition-transform duration-200 rotate-180 motion-reduce:transition-none motion-reduce:rotate-0'
                : 'transition-transform duration-200 motion-reduce:transition-none'
            }
          />
          <span>{drawing ? 'Sorteando...' : 'Sortear ideia'}</span>
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-surface)] px-3.5 py-2.5 text-[13px] leading-[1.45] text-[var(--nos-ink-primary)]"
        >
          <AlertCircle
            size={16}
            strokeWidth={1.75}
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
          />
          <span>{error}</span>
        </div>
      ) : null}

      {result ? (
        selected ? (
          <div
            key={`${selected.id}-${revealKey}`}
            className="flex flex-col gap-3 rounded-[14px] border border-[rgba(56,189,248,0.32)] bg-[var(--nos-surface)] p-4 transition-all duration-200 motion-reduce:transition-none"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center rounded-full bg-[var(--nos-blue-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-blue-text)]">
                {selected.category === 'food' ? 'Lugar para comer' : 'Date'}
              </span>
              <span className="tabular-nums-nos text-[12px] text-[var(--nos-ink-secondary)]">
                Entre {result.poolCount}{' '}
                {result.poolCount === 1 ? 'ideia' : 'ideias'}
              </span>
            </div>

            <div className="flex flex-col gap-1">
              <h4 className="font-display m-0 text-[20px] font-semibold leading-[1.25] text-[var(--nos-ink-primary)]">
                {selected.title}
              </h4>
              {selected.notes ? (
                <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
                  {selected.notes}
                </p>
              ) : null}
              <div className="mt-1 flex flex-wrap items-center gap-3 text-[13px] text-[var(--nos-blue-text)]">
                {selected.neighborhood ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin size={14} strokeWidth={1.75} aria-hidden="true" />
                    <span>{selected.neighborhood}</span>
                  </span>
                ) : null}
                {selected.budgetTier ? (
                  <span className="tabular-nums-nos font-medium">
                    {selected.budgetTier}
                  </span>
                ) : null}
                {safeUrl ? (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1 text-[13px] font-medium text-[var(--nos-blue-text)] hover:underline"
                  >
                    <ExternalLink
                      size={13}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>Abrir link</span>
                  </a>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--nos-border-subtle)] pt-3">
              <Link
                to={`/app/hub/agenda?ideaId=${encodeURIComponent(selected.id)}&ideaTitle=${encodeURIComponent(selected.title)}`}
                className="nos-btn-primary text-[14px] no-underline"
              >
                <CalendarPlus size={16} strokeWidth={2} aria-hidden="true" />
                <span>Marcar na Agenda</span>
              </Link>
              <button
                type="button"
                disabled={drawing}
                onClick={() => void runDraw(selected.id)}
                className="nos-btn-secondary"
              >
                <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>Sortear de novo</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] p-4 text-[14px] text-[var(--nos-ink-secondary)]">
            Nenhuma ideia encontrada com esses filtros. Experimente mudar o
            orçamento ou incluir ideias já feitas.
          </div>
        )
      ) : null}
    </section>
  );
}
