import type {
  GoalCategory,
  GoalDto,
  GoalStatus,
  TimelineItemDto,
} from '@nos/shared';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Pencil,
  Plus,
  Sparkles,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, apiFetch } from '../lib/api';

type StatusFilter = 'all' | GoalStatus;
type CategoryFilter = 'all' | GoalCategory;

interface GoalFormState {
  title: string;
  description: string;
  category: GoalCategory;
  targetDate: string;
  status: GoalStatus;
  manualProgress: string;
  steps: string[];
}

const GOAL_CATEGORY_LABELS: Record<GoalCategory, string> = {
  viagens: 'Viagens',
  financeiro: 'Financeiro',
  experiencias: 'Experiências',
  casa: 'Casa',
  saude: 'Saúde',
  outros: 'Outros',
};

const GOAL_STATUS_LABELS: Record<GoalStatus, string> = {
  EM_ANDAMENTO: 'Em andamento',
  CONCLUIDA: 'Concluída',
  PAUSADA: 'Pausada',
};

function formatIsoDatePtBr(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function emptyGoalForm(): GoalFormState {
  return {
    title: '',
    description: '',
    category: 'outros',
    targetDate: '',
    status: 'EM_ANDAMENTO',
    manualProgress: '',
    steps: [],
  };
}

export function GoalsSection() {
  const [goals, setGoals] = useState<GoalDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<GoalDto | null>(null);
  const [form, setForm] = useState<GoalFormState>(emptyGoalForm);
  const [draftStepTitle, setDraftStepTitle] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [busyGoalId, setBusyGoalId] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );
  const [newStepByGoal, setNewStepByGoal] = useState<Record<string, string>>(
    {},
  );
  const [manualDraftByGoal, setManualDraftByGoal] = useState<
    Record<string, number>
  >({});
  const [promotePublicByGoal, setPromotePublicByGoal] = useState<
    Record<string, boolean>
  >({});

  const loadSeqRef = useRef(0);

  const loadGoals = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoadError(null);
    setLoading(true);
    setGoals([]);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (categoryFilter !== 'all') params.set('category', categoryFilter);
      const query = params.toString();
      const data = await apiFetch<{ goals: GoalDto[] }>(
        query ? `/api/goals?${query}` : '/api/goals',
      );
      if (seq !== loadSeqRef.current) return;
      setGoals(data.goals);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setGoals([]);
      setLoadError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar as metas agora.',
      );
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [statusFilter, categoryFilter]);

  useEffect(() => {
    void loadGoals();
  }, [loadGoals]);

  function openCreateForm() {
    setFormError(null);
    setEditingGoal(null);
    setForm(emptyGoalForm());
    setDraftStepTitle('');
    setFormOpen(true);
  }

  function openEditForm(goal: GoalDto) {
    setFormError(null);
    setEditingGoal(goal);
    setConfirmingDeleteId(null);
    setDraftStepTitle('');
    setForm({
      title: goal.title,
      description: goal.description ?? '',
      category: goal.category,
      targetDate: goal.targetDate ?? '',
      status: goal.status,
      manualProgress:
        goal.manualProgress !== null ? String(goal.manualProgress) : '',
      steps: [],
    });
    setFormOpen(true);
  }

  function closeForm() {
    setFormError(null);
    setEditingGoal(null);
    setForm(emptyGoalForm());
    setDraftStepTitle('');
    setFormOpen(false);
  }

  function appendDraftStep() {
    const trimmed = draftStepTitle.trim();
    if (!trimmed) return;
    setForm((prev) => ({
      ...prev,
      steps: [...prev.steps, trimmed.slice(0, 160)],
    }));
    setDraftStepTitle('');
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = form.title.trim();
    if (!title) {
      setFormError('Informe um título para a meta.');
      return;
    }
    if (form.targetDate && !/^\d{4}-\d{2}-\d{2}$/.test(form.targetDate)) {
      setFormError('Informe uma data válida no formato AAAA-MM-DD.');
      return;
    }

    const parsedManual =
      form.manualProgress.trim() === ''
        ? null
        : Math.max(0, Math.min(100, Math.round(Number(form.manualProgress))));

    setFormError(null);
    setSaving(true);
    try {
      if (editingGoal) {
        const updated = await apiFetch<GoalDto>(`/api/goals/${editingGoal.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title,
            description: form.description.trim() || null,
            category: form.category,
            targetDate: form.targetDate || null,
            status: form.status,
            ...(editingGoal.steps.length === 0
              ? { manualProgress: parsedManual }
              : {}),
          }),
        });
        setGoals((prev) =>
          prev.map((goal) => (goal.id === updated.id ? updated : goal)),
        );
      } else {
        const created = await apiFetch<GoalDto>('/api/goals', {
          method: 'POST',
          body: JSON.stringify({
            title,
            description: form.description.trim() || null,
            category: form.category,
            targetDate: form.targetDate || null,
            manualProgress: form.steps.length === 0 ? parsedManual : null,
            steps: form.steps,
          }),
        });
        setGoals((prev) => [created, ...prev]);
      }
      closeForm();
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar a meta agora.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStep(
    goal: GoalDto,
    stepId: string,
    nextDone: boolean,
  ) {
    setActionError(null);
    setBusyGoalId(goal.id);
    try {
      const updated = await apiFetch<GoalDto>(
        `/api/goals/${goal.id}/steps/${stepId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ done: nextDone }),
        },
      );
      setGoals((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar a etapa.',
      );
    } finally {
      setBusyGoalId(null);
    }
  }

  async function handleAddStep(goal: GoalDto) {
    const title = (newStepByGoal[goal.id] ?? '').trim();
    if (!title) return;
    setActionError(null);
    setBusyGoalId(goal.id);
    try {
      const nextSortOrder =
        Math.max(-1, ...goal.steps.map((step) => step.sortOrder)) + 1;
      const updated = await apiFetch<GoalDto>(`/api/goals/${goal.id}/steps`, {
        method: 'POST',
        body: JSON.stringify({
          title,
          sortOrder: nextSortOrder,
        }),
      });
      setGoals((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      setNewStepByGoal((prev) => ({ ...prev, [goal.id]: '' }));
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível adicionar a etapa.',
      );
    } finally {
      setBusyGoalId(null);
    }
  }

  async function handleDeleteStep(goal: GoalDto, stepId: string) {
    setActionError(null);
    setBusyGoalId(goal.id);
    try {
      const updated = await apiFetch<GoalDto>(
        `/api/goals/${goal.id}/steps/${stepId}`,
        {
          method: 'DELETE',
        },
      );
      setGoals((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível remover a etapa.',
      );
    } finally {
      setBusyGoalId(null);
    }
  }

  async function handleSaveManualProgress(goal: GoalDto, value: number) {
    setActionError(null);
    setBusyGoalId(goal.id);
    try {
      const updated = await apiFetch<GoalDto>(`/api/goals/${goal.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ manualProgress: value }),
      });
      setGoals((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      setManualDraftByGoal((prev) => {
        const next = { ...prev };
        delete next[goal.id];
        return next;
      });
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar o progresso.',
      );
    } finally {
      setBusyGoalId(null);
    }
  }

  async function handleUpdateStatus(goal: GoalDto, nextStatus: GoalStatus) {
    setActionError(null);
    setBusyGoalId(goal.id);
    try {
      const updated = await apiFetch<GoalDto>(`/api/goals/${goal.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setGoals((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível alterar o status da meta.',
      );
    } finally {
      setBusyGoalId(null);
    }
  }

  async function handlePromoteToTimeline(goal: GoalDto) {
    setActionError(null);
    setBusyGoalId(goal.id);
    const isPublic = promotePublicByGoal[goal.id] ?? false;
    try {
      const data = await apiFetch<{
        goal: GoalDto;
        timelineItem: TimelineItemDto;
      }>(`/api/goals/${goal.id}/promote-timeline`, {
        method: 'POST',
        body: JSON.stringify({ isPublic }),
      });
      setGoals((prev) =>
        prev.map((item) => (item.id === data.goal.id ? data.goal : item)),
      );
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível registrar a meta na Linha do Tempo.',
      );
    } finally {
      setBusyGoalId(null);
    }
  }

  async function handleDeleteGoal(goal: GoalDto) {
    setActionError(null);
    setBusyGoalId(goal.id);
    try {
      await apiFetch<{ ok: boolean }>(`/api/goals/${goal.id}`, {
        method: 'DELETE',
      });
      setGoals((prev) => prev.filter((item) => item.id !== goal.id));
      setConfirmingDeleteId(null);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir a meta.',
      );
    } finally {
      setBusyGoalId(null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="font-display m-0 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--nos-ink-primary)]">
            Metas
          </h2>
          <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
            Planos e conquistas compartilhados com etapas e progresso.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="nos-btn-primary w-full sm:w-auto"
        >
          <Plus size={18} strokeWidth={2} aria-hidden="true" />
          <span>Nova meta</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filtrar metas por status"
          className="inline-flex flex-wrap rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] p-1"
        >
          {(
            [
              { value: 'all', label: 'Todas' },
              { value: 'EM_ANDAMENTO', label: 'Em andamento' },
              { value: 'CONCLUIDA', label: 'Concluídas' },
              { value: 'PAUSADA', label: 'Pausadas' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={statusFilter === opt.value}
              onClick={() => setStatusFilter(opt.value)}
              className={[
                'min-h-[44px] rounded-[9px] px-3 text-[13px] font-medium transition-colors motion-reduce:transition-none',
                statusFilter === opt.value
                  ? 'bg-[var(--nos-elevated)] text-[var(--nos-green-text)]'
                  : 'text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
              ].join(' ')}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 text-[13px] text-[var(--nos-ink-secondary)]">
          <span className="sr-only">Filtrar por categoria</span>
          <select
            aria-label="Filtrar por categoria"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as CategoryFilter)}
            className="nos-input min-h-[44px] w-auto py-2"
          >
            <option value="all">Todas as categorias</option>
            {(Object.keys(GOAL_CATEGORY_LABELS) as GoalCategory[]).map((cat) => (
              <option key={cat} value={cat}>
                {GOAL_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {formOpen ? (
        <section
          aria-label={editingGoal ? 'Editar meta' : 'Nova meta'}
          className="nos-card p-4 sm:p-5"
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
                {editingGoal ? 'Editar meta' : 'Criar nova meta'}
              </h3>
              <button
                type="button"
                onClick={closeForm}
                aria-label="Fechar formulário de meta"
                className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)]"
              >
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="goal-title"
                className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
              >
                Título
              </label>
              <input
                id="goal-title"
                type="text"
                maxLength={120}
                value={form.title}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="Ex: Viagem para o Chile"
                className="nos-input"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="goal-category"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Categoria
                </label>
                <select
                  id="goal-category"
                  value={form.category}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      category: e.target.value as GoalCategory,
                    }))
                  }
                  className="nos-input"
                >
                  {(Object.keys(GOAL_CATEGORY_LABELS) as GoalCategory[]).map(
                    (cat) => (
                      <option key={cat} value={cat}>
                        {GOAL_CATEGORY_LABELS[cat]}
                      </option>
                    ),
                  )}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="goal-target-date"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Data alvo
                </label>
                <input
                  id="goal-target-date"
                  type="date"
                  value={form.targetDate}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, targetDate: e.target.value }))
                  }
                  className="nos-input tabular-nums-nos"
                />
              </div>
            </div>

            {editingGoal ? (
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="goal-status"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Status
                </label>
                <select
                  id="goal-status"
                  value={form.status}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      status: e.target.value as GoalStatus,
                    }))
                  }
                  className="nos-input"
                >
                  {(Object.keys(GOAL_STATUS_LABELS) as GoalStatus[]).map(
                    (status) => (
                      <option key={status} value={status}>
                        {GOAL_STATUS_LABELS[status]}
                      </option>
                    ),
                  )}
                </select>
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="goal-description"
                className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
              >
                Descrição
              </label>
              <textarea
                id="goal-description"
                rows={3}
                maxLength={2000}
                value={form.description}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, description: e.target.value }))
                }
                placeholder="Detalhes sobre essa meta..."
                className="nos-input min-h-[88px] resize-y"
              />
            </div>

            {!editingGoal ? (
              <div className="flex flex-col gap-2">
                <label
                  htmlFor="goal-step-draft"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Etapa da meta (opcional)
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="goal-step-draft"
                    type="text"
                    maxLength={160}
                    value={draftStepTitle}
                    onChange={(e) => setDraftStepTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        appendDraftStep();
                      }
                    }}
                    placeholder="Ex: Pesquisar passagens"
                    className="nos-input min-w-[200px] flex-1"
                  />
                  <button
                    type="button"
                    onClick={appendDraftStep}
                    className="nos-btn-secondary"
                  >
                    <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>Adicionar etapa</span>
                  </button>
                </div>

                {form.steps.length > 0 ? (
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {form.steps.map((stepTitle, idx) => (
                      <li
                        key={`${stepTitle}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3 py-1.5 text-[14px] text-[var(--nos-ink-primary)]"
                      >
                        <span>{stepTitle}</span>
                        <button
                          type="button"
                          aria-label={`Remover etapa ${stepTitle}`}
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              steps: prev.steps.filter((_, i) => i !== idx),
                            }))
                          }
                          className="inline-flex h-11 w-11 items-center justify-center rounded-[8px] text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]"
                        >
                          <X size={16} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {(editingGoal ? editingGoal.steps.length === 0 : form.steps.length === 0) ? (
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="goal-manual-progress"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Progresso manual (0–100%)
                </label>
                <input
                  id="goal-manual-progress"
                  type="number"
                  min={0}
                  max={100}
                  value={form.manualProgress}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      manualProgress: e.target.value,
                    }))
                  }
                  placeholder="Opcional"
                  className="nos-input tabular-nums-nos"
                />
              </div>
            ) : null}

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
                  : editingGoal
                    ? 'Salvar alterações'
                    : 'Criar meta'}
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
            onClick={() => void loadGoals()}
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
          Carregando metas...
        </div>
      ) : loadError ? null : goals.length > 0 ? (
        <div className="flex flex-col gap-4">
          {goals.map((goal) => {
            const busy = busyGoalId === goal.id;
            const confirmingDelete = confirmingDeleteId === goal.id;
            const draftManual = manualDraftByGoal[goal.id] ?? goal.progress;
            const hasUnsavedManual =
              manualDraftByGoal[goal.id] !== undefined &&
              manualDraftByGoal[goal.id] !== goal.progress;
            const isComplete = goal.status === 'CONCLUIDA';

            return (
              <article
                key={goal.id}
                className="nos-card flex flex-col gap-4 p-4 sm:p-5"
              >
                <header className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={
                        isComplete
                          ? 'inline-flex items-center gap-1 rounded-full bg-[var(--nos-green-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-green-text)]'
                          : goal.status === 'EM_ANDAMENTO'
                            ? 'inline-flex items-center gap-1 rounded-full bg-[var(--nos-blue-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-blue-text)]'
                            : 'inline-flex items-center gap-1 rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-ink-secondary)]'
                      }
                    >
                      <span>{GOAL_STATUS_LABELS[goal.status]}</span>
                    </span>

                    <span className="inline-flex items-center rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-ink-secondary)]">
                      {GOAL_CATEGORY_LABELS[goal.category]}
                    </span>

                    {goal.targetDate ? (
                      <span className="tabular-nums-nos inline-flex items-center gap-1 text-[12px] text-[var(--nos-blue-text)]">
                        <Calendar
                          size={13}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>{formatIsoDatePtBr(goal.targetDate)}</span>
                      </span>
                    ) : null}
                  </div>

                  <span
                    className={[
                      'tabular-nums-nos text-[15px] font-semibold',
                      isComplete || goal.progress === 100
                        ? 'text-[var(--nos-green-text)]'
                        : 'text-[var(--nos-blue-text)]',
                    ].join(' ')}
                  >
                    {goal.progress}%
                  </span>
                </header>

                <div className="flex flex-col gap-1.5">
                  <h3 className="font-display m-0 text-[18px] font-semibold leading-[1.3] tracking-[-0.01em] text-[var(--nos-ink-primary)]">
                    {goal.title}
                  </h3>
                  {goal.description ? (
                    <p className="m-0 whitespace-pre-wrap text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
                      {goal.description}
                    </p>
                  ) : null}
                </div>

                <div
                  role="progressbar"
                  aria-valuenow={goal.progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Progresso de ${goal.title}`}
                  className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--nos-elevated)]"
                >
                  <div
                    className={[
                      'h-full rounded-full transition-all duration-200 motion-reduce:transition-none',
                      isComplete || goal.progress === 100
                        ? 'bg-[var(--nos-green)]'
                        : 'bg-[var(--nos-blue)]',
                    ].join(' ')}
                    style={{ width: `${goal.progress}%` }}
                  />
                </div>

                {goal.steps.length > 0 ? (
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {goal.steps.map((step) => (
                      <li
                        key={step.id}
                        className="flex items-center justify-between gap-2 rounded-[10px] px-1 hover:bg-[var(--nos-elevated)]"
                      >
                        <label className="flex min-h-[44px] flex-1 cursor-pointer items-center gap-3 py-1 text-[14px] text-[var(--nos-ink-primary)]">
                          <input
                            type="checkbox"
                            checked={step.done}
                            disabled={busy}
                            onChange={(e) =>
                              void handleToggleStep(
                                goal,
                                step.id,
                                e.target.checked,
                              )
                            }
                            className="h-5 w-5 shrink-0 accent-[var(--nos-green)]"
                          />
                          <span
                            className={
                              step.done
                                ? 'text-[var(--nos-ink-secondary)] line-through'
                                : 'text-[var(--nos-ink-primary)]'
                            }
                          >
                            {step.title}
                          </span>
                        </label>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Remover etapa ${step.title}`}
                          onClick={() => void handleDeleteStep(goal, step.id)}
                          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-surface)] hover:text-[var(--nos-ink-primary)] disabled:opacity-45"
                        >
                          <Trash2
                            size={15}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="flex flex-col gap-2 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`goal-slider-${goal.id}`}
                        className="text-[13px] font-medium text-[var(--nos-ink-secondary)]"
                      >
                        Progresso manual
                      </label>
                      <span className="tabular-nums-nos text-[13px] font-semibold text-[var(--nos-ink-primary)]">
                        {draftManual}%
                      </span>
                    </div>
                    <input
                      id={`goal-slider-${goal.id}`}
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={draftManual}
                      onChange={(e) =>
                        setManualDraftByGoal((prev) => ({
                          ...prev,
                          [goal.id]: Number(e.target.value),
                        }))
                      }
                      className="min-h-[44px] w-full accent-[var(--nos-green)]"
                    />
                    {hasUnsavedManual ? (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleSaveManualProgress(goal, draftManual)
                          }
                          className="nos-btn-secondary text-[12px]"
                        >
                          Salvar progresso
                        </button>
                      </div>
                    ) : null}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAddStep(goal);
                  }}
                  className="flex flex-wrap gap-2"
                >
                  <input
                    type="text"
                    maxLength={160}
                    aria-label={`Nova etapa para ${goal.title}`}
                    value={newStepByGoal[goal.id] ?? ''}
                    onChange={(e) =>
                      setNewStepByGoal((prev) => ({
                        ...prev,
                        [goal.id]: e.target.value,
                      }))
                    }
                    placeholder="Adicionar nova etapa..."
                    className="nos-input min-h-[44px] min-w-[180px] flex-1 py-2"
                  />
                  <button
                    type="submit"
                    disabled={busy || !(newStepByGoal[goal.id] ?? '').trim()}
                    className="nos-btn-secondary"
                  >
                    <Plus size={15} strokeWidth={1.75} aria-hidden="true" />
                    <span>Adicionar</span>
                  </button>
                </form>

                {isComplete ? (
                  goal.promotedTimelineItemId ? (
                    <div className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[var(--nos-green-soft)] px-3 py-1.5 text-[12px] font-medium text-[var(--nos-green-text)]">
                      <CheckCircle2
                        size={14}
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      <span>Registrada na Linha do Tempo</span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3 rounded-[12px] border border-[rgba(52,211,153,0.28)] bg-[var(--nos-green-soft)] px-3.5 py-2.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handlePromoteToTimeline(goal)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[var(--nos-green)] px-3.5 text-[13px] font-semibold text-[var(--nos-canvas)] disabled:opacity-45"
                      >
                        <Sparkles
                          size={15}
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                        <span>Registrar na Linha do Tempo</span>
                      </button>
                      <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-[12px] font-medium text-[var(--nos-green-text)]">
                        <input
                          type="checkbox"
                          checked={promotePublicByGoal[goal.id] ?? false}
                          onChange={(e) =>
                            setPromotePublicByGoal((prev) => ({
                              ...prev,
                              [goal.id]: e.target.checked,
                            }))
                          }
                          className="h-4 w-4 accent-[var(--nos-green)]"
                        />
                        <span>Tornar pública na vitrine</span>
                      </label>
                    </div>
                  )
                ) : null}

                <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border-subtle)] pt-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleUpdateStatus(
                        goal,
                        isComplete ? 'EM_ANDAMENTO' : 'CONCLUIDA',
                      )
                    }
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] px-3 text-[12px] font-medium text-[var(--nos-ink-primary)] hover:border-[rgba(255,255,255,0.22)] disabled:opacity-45"
                  >
                    <CheckCircle2
                      size={14}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>
                      {isComplete ? 'Reabrir meta' : 'Marcar como concluída'}
                    </span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openEditForm(goal)}
                      aria-label={`Editar meta ${goal.title}`}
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
                          prev === goal.id ? null : goal.id,
                        )
                      }
                      aria-label={`Excluir meta ${goal.title}`}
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
                    aria-label="Confirmar exclusão da meta"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] text-[var(--nos-ink-primary)]"
                  >
                    <span>Excluir esta meta permanentemente?</span>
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
                        onClick={() => void handleDeleteGoal(goal)}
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
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--nos-green-soft)] text-[var(--nos-green-text)]">
            <Target size={20} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <h3 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
            Nenhuma meta registrada ainda
          </h3>
          <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
            Defina planos compartilhados com etapas e acompanhe o progresso
            juntos.
          </p>
        </section>
      )}
    </div>
  );
}
