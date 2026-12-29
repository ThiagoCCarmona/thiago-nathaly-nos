import {
  isGoogleMapsUrl,
  isSafeHttpUrl,
  type BudgetTier,
  type CoupleUsername,
  type IdeaCategory,
  type IdeaDto,
} from '@nos/shared';
import {
  AlertCircle,
  CalendarPlus,
  CheckCircle2,
  Circle,
  Dices,
  ExternalLink,
  Gift,
  Heart,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';
import { IdeasGeneratorPanel } from './IdeasGeneratorPanel';
import { IdeasRandomizerPanel } from './IdeasRandomizerPanel';

export type IdeasSubTab = 'dates' | 'lugares' | 'presentes' | 'secreto';
type GiftFilter = 'all' | 'nathaly' | 'thiago' | 'secret';

interface IdeaFormState {
  category: IdeaCategory;
  title: string;
  notes: string;
  neighborhood: string;
  budgetTier: BudgetTier | '';
  tagsText: string;
  url: string;
  isSecret: boolean;
  targetUsername: CoupleUsername | '';
}

interface IdeasSectionProps {
  initialSub?: string | null;
  onSubChange?: (sub: IdeasSubTab) => void;
}

function parseInitialSub(raw?: string | null): {
  category: IdeaCategory;
  giftFilter: GiftFilter;
} {
  if (raw === 'lugares') return { category: 'food', giftFilter: 'all' };
  if (raw === 'presentes') return { category: 'gift', giftFilter: 'all' };
  if (raw === 'secreto') return { category: 'gift', giftFilter: 'secret' };
  return { category: 'date', giftFilter: 'all' };
}

function toSubTab(category: IdeaCategory, giftFilter: GiftFilter): IdeasSubTab {
  if (category === 'food') return 'lugares';
  if (category === 'gift') {
    return giftFilter === 'secret' ? 'secreto' : 'presentes';
  }
  return 'dates';
}

function emptyIdeaForm(
  category: IdeaCategory,
  giftFilter: GiftFilter,
): IdeaFormState {
  return {
    category,
    title: '',
    notes: '',
    neighborhood: '',
    budgetTier: '',
    tagsText: '',
    url: '',
    isSecret: category === 'gift' && giftFilter === 'secret',
    targetUsername:
      category === 'gift' &&
      (giftFilter === 'nathaly' || giftFilter === 'thiago')
        ? giftFilter
        : '',
  };
}

function parseTags(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const piece of raw.split(',')) {
    const trimmed = piece.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed.slice(0, 40));
    if (out.length >= 8) break;
  }
  return out;
}

function formatPartnerName(username: CoupleUsername): string {
  return username === 'nathaly' ? 'Nathaly' : 'Thiago';
}

export function IdeasSection({ initialSub, onSubChange }: IdeasSectionProps) {
  const { user } = useAuth();
  const initial = parseInitialSub(initialSub);

  const [category, setCategory] = useState<IdeaCategory>(initial.category);
  const [giftFilter, setGiftFilter] = useState<GiftFilter>(initial.giftFilter);

  const [ideas, setIdeas] = useState<IdeaDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [randomizerOpen, setRandomizerOpen] = useState(false);
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingIdea, setEditingIdea] = useState<IdeaDto | null>(null);
  const [form, setForm] = useState<IdeaFormState>(() =>
    emptyIdeaForm(initial.category, initial.giftFilter),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );

  const loadSeqRef = useRef(0);

  const loadIdeas = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoadError(null);
    setLoading(true);
    setIdeas([]);
    try {
      const params = new URLSearchParams();
      params.set('category', category);
      if (category === 'gift') {
        if (giftFilter === 'secret') {
          params.set('secretOnly', 'true');
        } else if (giftFilter === 'nathaly' || giftFilter === 'thiago') {
          params.set('targetUsername', giftFilter);
        }
      }
      const data = await apiFetch<{ ideas: IdeaDto[] }>(
        `/api/ideas?${params.toString()}`,
      );
      if (seq !== loadSeqRef.current) return;
      setIdeas(data.ideas);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setIdeas([]);
      setLoadError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar as ideias agora.',
      );
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [category, giftFilter]);

  useEffect(() => {
    void loadIdeas();
  }, [loadIdeas]);

  useEffect(() => {
    if (!initialSub) return;
    const parsed = parseInitialSub(initialSub);
    setCategory((prev) => (prev === parsed.category ? prev : parsed.category));
    setGiftFilter((prev) =>
      prev === parsed.giftFilter ? prev : parsed.giftFilter,
    );
  }, [initialSub]);

  function selectCategory(next: IdeaCategory) {
    const nextGiftFilter: GiftFilter = next === 'gift' ? giftFilter : 'all';
    setCategory(next);
    setGiftFilter(nextGiftFilter);
    setConfirmingDeleteId(null);
    onSubChange?.(toSubTab(next, nextGiftFilter));
  }

  function selectGiftFilter(next: GiftFilter) {
    setGiftFilter(next);
    setConfirmingDeleteId(null);
    onSubChange?.(toSubTab('gift', next));
  }

  function matchesCurrentView(idea: IdeaDto): boolean {
    if (idea.category !== category) return false;
    if (category === 'gift') {
      if (giftFilter === 'secret') return idea.isSecret;
      if (giftFilter === 'nathaly' || giftFilter === 'thiago') {
        return idea.targetUsername === giftFilter;
      }
    }
    return true;
  }

  function openCreateForm() {
    setFormError(null);
    setEditingIdea(null);
    setForm(emptyIdeaForm(category, giftFilter));
    setFormOpen(true);
  }

  function openEditForm(idea: IdeaDto) {
    setFormError(null);
    setEditingIdea(idea);
    setConfirmingDeleteId(null);
    setForm({
      category: idea.category,
      title: idea.title,
      notes: idea.notes ?? '',
      neighborhood: idea.neighborhood ?? '',
      budgetTier: idea.budgetTier ?? '',
      tagsText: idea.tags.join(', '),
      url: idea.url ?? '',
      isSecret: idea.isSecret,
      targetUsername: idea.targetUsername ?? '',
    });
    setFormOpen(true);
  }

  function closeForm() {
    setFormError(null);
    setFormOpen(false);
    setEditingIdea(null);
    setForm(emptyIdeaForm(category, giftFilter));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = form.title.trim();
    if (!title) {
      setFormError('Informe um título para a ideia.');
      return;
    }

    const trimmedUrl = form.url.trim();
    if (trimmedUrl && !isSafeHttpUrl(trimmedUrl)) {
      setFormError('Use um link válido começando com http:// ou https://.');
      return;
    }

    const payload = {
      category: form.category,
      title,
      notes: form.notes.trim() || null,
      neighborhood: form.neighborhood.trim() || null,
      budgetTier: form.budgetTier || null,
      tags: parseTags(form.tagsText),
      url: trimmedUrl || null,
      isSecret: form.category === 'gift' ? form.isSecret : false,
      targetUsername:
        form.category === 'gift' ? form.targetUsername || null : null,
    };

    setFormError(null);
    setSaving(true);
    try {
      if (editingIdea) {
        const updated = await apiFetch<IdeaDto>(`/api/ideas/${editingIdea.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setIdeas((prev) =>
          matchesCurrentView(updated)
            ? prev.map((item) => (item.id === updated.id ? updated : item))
            : prev.filter((item) => item.id !== updated.id),
        );
      } else {
        const created = await apiFetch<IdeaDto>('/api/ideas', {
          method: 'POST',
          body: JSON.stringify({ ...payload, source: 'manual' }),
        });
        if (matchesCurrentView(created)) {
          setIdeas((prev) => [created, ...prev]);
        } else {
          const nextGiftFilter: GiftFilter =
            created.category === 'gift' && created.isSecret
              ? 'secret'
              : 'all';
          setCategory(created.category);
          setGiftFilter(nextGiftFilter);
          onSubChange?.(toSubTab(created.category, nextGiftFilter));
        }
      }
      closeForm();
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar a ideia agora.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStatus(idea: IdeaDto) {
    setActionError(null);
    setBusyId(idea.id);
    const nextStatus = idea.status === 'done' ? 'pending' : 'done';
    try {
      const updated = await apiFetch<IdeaDto>(`/api/ideas/${idea.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setIdeas((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar o status da ideia.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(idea: IdeaDto) {
    setActionError(null);
    setBusyId(idea.id);
    try {
      await apiFetch<{ ok: boolean }>(`/api/ideas/${idea.id}`, {
        method: 'DELETE',
      });
      setIdeas((prev) => prev.filter((item) => item.id !== idea.id));
      setConfirmingDeleteId(null);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir a ideia.',
      );
    } finally {
      setBusyId(null);
    }
  }

  const canToggleSecret =
    form.category === 'gift' &&
    (!editingIdea || editingIdea.ownerUserId === user?.id);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="font-display m-0 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--nos-ink-primary)]">
            Ideias
          </h2>
          <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
            Dates, lugares para conhecer e lista de presentes com modo secreto.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-expanded={randomizerOpen}
            onClick={() => setRandomizerOpen((prev) => !prev)}
            className="nos-btn-secondary"
          >
            <Dices size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>Sortear</span>
          </button>
          <button
            type="button"
            aria-expanded={generatorOpen}
            onClick={() => setGeneratorOpen((prev) => !prev)}
            className="nos-btn-secondary"
          >
            <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>Gerar com IA</span>
          </button>
          <button
            type="button"
            onClick={openCreateForm}
            className="nos-btn-primary"
          >
            <Plus size={18} strokeWidth={2} aria-hidden="true" />
            <span>Nova ideia</span>
          </button>
        </div>
      </div>

      <div
        role="group"
        aria-label="Categorias de ideias"
        className="flex flex-wrap gap-2"
      >
        {(
          [
            { value: 'date', label: 'Dates', Icon: Heart },
            { value: 'food', label: 'Lugares para comer', Icon: Utensils },
            { value: 'gift', label: 'Presentes', Icon: Gift },
          ] as const
        ).map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            aria-pressed={category === value}
            onClick={() => selectCategory(value)}
            className={[
              'inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-[14px] font-medium transition-colors motion-reduce:transition-none',
              category === value
                ? 'border-[rgba(255,77,148,0.42)] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]'
                : 'border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
            ].join(' ')}
          >
            <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {category === 'gift' ? (
        <div
          role="group"
          aria-label="Filtros de presentes"
          className="flex flex-wrap gap-2"
        >
          {(
            [
              { value: 'all', label: 'Todos' },
              { value: 'nathaly', label: 'Desejos da Nathaly' },
              { value: 'thiago', label: 'Desejos do Thiago' },
              { value: 'secret', label: 'Modo Secreto' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={giftFilter === opt.value}
              onClick={() => selectGiftFilter(opt.value)}
              className={[
                'inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border px-3 text-[13px] font-medium transition-colors motion-reduce:transition-none',
                giftFilter === opt.value
                  ? 'border-[rgba(56,189,248,0.36)] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]'
                  : 'border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
              ].join(' ')}
            >
              {opt.value === 'secret' ? (
                <Lock size={14} strokeWidth={1.75} aria-hidden="true" />
              ) : null}
              <span>{opt.label}</span>
            </button>
          ))}
        </div>
      ) : null}

      {randomizerOpen ? (
        <IdeasRandomizerPanel onClose={() => setRandomizerOpen(false)} />
      ) : null}

      {generatorOpen ? (
        <IdeasGeneratorPanel
          initialCategory={category}
          currentUsername={user?.username ?? null}
          onClose={() => setGeneratorOpen(false)}
          onIdeaSaved={(created) => {
            if (matchesCurrentView(created)) {
              setIdeas((prev) => [created, ...prev]);
            }
          }}
        />
      ) : null}

      {formOpen ? (
        <section
          aria-label={editingIdea ? 'Editar ideia' : 'Nova ideia'}
          className="nos-card p-4 sm:p-5"
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
                {editingIdea ? 'Editar ideia' : 'Adicionar ideia'}
              </h3>
              <button
                type="button"
                onClick={closeForm}
                aria-label="Fechar formulário de ideia"
                className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)]"
              >
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="idea-category"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Categoria
                </label>
                <select
                  id="idea-category"
                  value={form.category}
                  onChange={(e) => {
                    const nextCat = e.target.value as IdeaCategory;
                    setForm((prev) => ({
                      ...prev,
                      category: nextCat,
                      isSecret: nextCat === 'gift' ? prev.isSecret : false,
                      targetUsername:
                        nextCat === 'gift' ? prev.targetUsername : '',
                    }));
                  }}
                  className="nos-input"
                >
                  <option value="date">Date</option>
                  <option value="food">Lugar para comer</option>
                  <option value="gift">Presente</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="idea-budget"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Orçamento
                </label>
                <select
                  id="idea-budget"
                  value={form.budgetTier}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      budgetTier: e.target.value as BudgetTier | '',
                    }))
                  }
                  className="nos-input"
                >
                  <option value="">Sem definição</option>
                  <option value="$">$ — Econômico</option>
                  <option value="$$">$$ — Moderado</option>
                  <option value="$$$">$$$ — Especial</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="idea-title"
                className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
              >
                Título
              </label>
              <input
                id="idea-title"
                type="text"
                maxLength={120}
                value={form.title}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="Ex: Jantar à luz de velas"
                className="nos-input"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="idea-neighborhood"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Bairro / região
                </label>
                <input
                  id="idea-neighborhood"
                  type="text"
                  maxLength={100}
                  value={form.neighborhood}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      neighborhood: e.target.value,
                    }))
                  }
                  placeholder="Opcional"
                  className="nos-input"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="idea-tags"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Tags
                </label>
                <input
                  id="idea-tags"
                  type="text"
                  value={form.tagsText}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, tagsText: e.target.value }))
                  }
                  placeholder="Ex: ar livre, café, noite"
                  className="nos-input"
                />
              </div>
            </div>

            {form.category === 'gift' ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="idea-target"
                    className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                  >
                    Para quem?
                  </label>
                  <select
                    id="idea-target"
                    value={form.targetUsername}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        targetUsername: e.target.value as CoupleUsername | '',
                      }))
                    }
                    className="nos-input"
                  >
                    <option value="">Sem destinatário</option>
                    <option value="nathaly">Nathaly</option>
                    <option value="thiago">Thiago</option>
                  </select>
                </div>

                {canToggleSecret ? (
                  <div className="flex flex-col justify-end gap-1.5">
                    <button
                      type="button"
                      aria-pressed={form.isSecret}
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          isSecret: !prev.isSecret,
                        }))
                      }
                      className={[
                        'inline-flex min-h-[48px] items-center justify-between gap-2 rounded-[12px] border px-3.5 text-[14px] font-medium transition-colors motion-reduce:transition-none',
                        form.isSecret
                          ? 'border-[rgba(56,189,248,0.42)] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]'
                          : 'border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)]',
                      ].join(' ')}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Lock
                          size={16}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>Modo secreto</span>
                      </span>
                      <span className="rounded-full bg-[rgba(5,5,7,0.45)] px-2 py-0.5 text-[11px] font-medium">
                        {form.isSecret ? 'Só você vê' : 'Compartilhado'}
                      </span>
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="idea-url"
                className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
              >
                Link
              </label>
              <input
                id="idea-url"
                type="url"
                maxLength={2048}
                value={form.url}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, url: e.target.value }))
                }
                placeholder="https://... (opcional)"
                className="nos-input"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="idea-notes"
                className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
              >
                Notas
              </label>
              <textarea
                id="idea-notes"
                rows={3}
                maxLength={2000}
                value={form.notes}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, notes: e.target.value }))
                }
                placeholder="Detalhes, horários ou dicas..."
                className="nos-input min-h-[88px] resize-y"
              />
            </div>

            {formError ? (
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
                <span>{formError}</span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--nos-border-subtle)] pt-3">
              <button
                type="button"
                onClick={closeForm}
                className="nos-btn-secondary"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="nos-btn-primary"
              >
                {saving
                  ? 'Salvando...'
                  : editingIdea
                    ? 'Salvar alterações'
                    : 'Salvar ideia'}
              </button>
            </div>
          </form>
        </section>
      ) : null}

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
            onClick={() => void loadIdeas()}
            className="nos-btn-secondary px-3 text-[13px]"
          >
            Tentar novamente
          </button>
        </div>
      ) : null}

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

      {loading ? (
        <div className="nos-card p-6 text-[14px] text-[var(--nos-ink-secondary)]">
          Carregando ideias...
        </div>
      ) : loadError ? null : ideas.length > 0 ? (
        <div className="flex flex-col gap-3">
          {ideas.map((idea) => {
            const busy = busyId === idea.id;
            const confirmingDelete = confirmingDeleteId === idea.id;
            const safeUrl =
              idea.url && isSafeHttpUrl(idea.url) ? idea.url : null;

            return (
              <article
                key={idea.id}
                className="nos-card flex flex-col gap-3 p-4 sm:p-5"
              >
                <header className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={
                        idea.status === 'done'
                          ? 'inline-flex items-center gap-1 rounded-full bg-[var(--nos-green-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-green-text)]'
                          : 'inline-flex items-center gap-1 rounded-full bg-[var(--nos-blue-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-blue-text)]'
                      }
                    >
                      {idea.status === 'done' ? (
                        <CheckCircle2
                          size={12}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : (
                        <Circle
                          size={12}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                      <span>
                        {idea.status === 'done' ? 'Já fizemos' : 'Quero fazer'}
                      </span>
                    </span>

                    {idea.isSecret ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[rgba(56,189,248,0.36)] bg-[var(--nos-blue-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-blue-text)]">
                        <Lock size={11} strokeWidth={2} aria-hidden="true" />
                        <span>Só você vê</span>
                      </span>
                    ) : null}

                    {idea.targetUsername ? (
                      <span className="inline-flex items-center rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-ink-secondary)]">
                        Para {formatPartnerName(idea.targetUsername)}
                      </span>
                    ) : null}

                    {idea.budgetTier ? (
                      <span className="tabular-nums-nos inline-flex items-center rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-ink-primary)]">
                        {idea.budgetTier}
                      </span>
                    ) : null}

                    {idea.source === 'gemini' ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-blue-text)]">
                        <Sparkles
                          size={11}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>Sugestão IA</span>
                      </span>
                    ) : null}
                  </div>
                </header>

                <div className="flex flex-col gap-1.5">
                  <h3 className="font-display m-0 text-[18px] font-semibold leading-[1.3] tracking-[-0.01em] text-[var(--nos-ink-primary)]">
                    {idea.title}
                  </h3>
                  {idea.notes ? (
                    <p className="m-0 whitespace-pre-wrap text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
                      {idea.notes}
                    </p>
                  ) : null}

                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {idea.neighborhood ? (
                      <span className="inline-flex items-center gap-1 text-[13px] text-[var(--nos-blue-text)]">
                        <MapPin
                          size={14}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>{idea.neighborhood}</span>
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
                        <span>
                          {isGoogleMapsUrl(safeUrl)
                            ? 'Abrir no Google Maps'
                            : 'Abrir link'}
                        </span>
                      </a>
                    ) : null}
                  </div>

                  {idea.tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {idea.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--nos-ink-secondary)]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border-subtle)] pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleStatus(idea)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] px-3 text-[12px] font-medium text-[var(--nos-ink-primary)] transition-colors hover:border-[rgba(255,255,255,0.22)] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
                    >
                      {idea.status === 'done' ? (
                        <>
                          <Circle
                            size={14}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>Marcar pendente</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2
                            size={14}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>Já fizemos</span>
                        </>
                      )}
                    </button>

                    {!idea.isSecret ? (
                      <Link
                        to={`/app/hub/agenda?ideaId=${encodeURIComponent(idea.id)}&ideaTitle=${encodeURIComponent(idea.title)}`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[rgba(255,77,148,0.34)] bg-[var(--nos-pink-soft)] px-3 text-[12px] font-medium text-[var(--nos-pink-text)] no-underline transition-colors hover:border-[rgba(255,77,148,0.52)] motion-reduce:transition-none"
                      >
                        <CalendarPlus
                          size={14}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>Agendar</span>
                      </Link>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openEditForm(idea)}
                      aria-label={`Editar ideia ${idea.title}`}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3 text-[12px] font-medium text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)] disabled:opacity-45"
                    >
                      <Pencil
                        size={14}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>Editar</span>
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setConfirmingDeleteId((prev) =>
                          prev === idea.id ? null : idea.id,
                        )
                      }
                      aria-label={`Excluir ideia ${idea.title}`}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)] disabled:opacity-45"
                    >
                      <Trash2
                        size={16}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </footer>

                {confirmingDelete ? (
                  <div
                    role="group"
                    aria-label="Confirmar exclusão da ideia"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] text-[var(--nos-ink-primary)]"
                  >
                    <span>Excluir esta ideia permanentemente?</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmingDeleteId(null)}
                        className="min-h-[44px] rounded-[10px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3 text-[12px] font-medium text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDelete(idea)}
                        className="min-h-[44px] rounded-[10px] bg-[var(--nos-ink-primary)] px-3 text-[12px] font-semibold text-[var(--nos-canvas)] disabled:opacity-45"
                      >
                        Confirmar
                      </button>
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : (
        <section className="nos-card flex flex-col items-start gap-3 p-6">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]">
            {category === 'food' ? (
              <Utensils size={20} strokeWidth={1.75} aria-hidden="true" />
            ) : category === 'gift' ? (
              giftFilter === 'secret' ? (
                <Lock size={20} strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Gift size={20} strokeWidth={1.75} aria-hidden="true" />
              )
            ) : (
              <Heart size={20} strokeWidth={1.75} aria-hidden="true" />
            )}
          </span>
          <h3 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
            {category === 'gift' && giftFilter === 'secret'
              ? 'Nenhuma ideia secreta por aqui ainda'
              : 'Nenhuma ideia cadastrada ainda'}
          </h3>
          <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
            {category === 'gift' && giftFilter === 'secret'
              ? 'Salve surpresas com o cadeado ativado. Só você consegue visualizar esta lista.'
              : 'Adicione manualmente ou use o gerador Gemini para descobrir novas ideias.'}
          </p>
        </section>
      )}
    </div>
  );
}
