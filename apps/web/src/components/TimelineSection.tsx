import type { MediaAttachment, TimelineItemDto } from '@nos/shared';
import {
  AlertCircle,
  Calendar,
  Globe,
  ImagePlus,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Trash2,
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
import { PhotoLightbox, type LightboxPhoto } from './PhotoLightbox';
import { ApiError, apiFetch, apiUploadImage } from '../lib/api';
import { getLocalTodayIsoDate } from '../lib/dates';

type VisibilityFilter = 'all' | 'public' | 'private';

interface TimelineFormState {
  title: string;
  eventDate: string;
  locationName: string;
  description: string;
  isPublic: boolean;
  media: MediaAttachment[];
}

interface MonthGroup {
  monthKey: string;
  monthIndex: number;
  monthLabel: string;
  items: TimelineItemDto[];
}

interface YearGroup {
  year: string;
  months: MonthGroup[];
}

const MONTH_NAMES_PT_BR = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

const MAX_TIMELINE_PHOTOS = 10;

function formatIsoDatePtBr(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) {
    return isoDate;
  }
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function emptyFormState(): TimelineFormState {
  return {
    title: '',
    eventDate: getLocalTodayIsoDate(),
    locationName: '',
    description: '',
    isPublic: false,
    media: [],
  };
}

function groupItemsByYearAndMonth(
  items: readonly TimelineItemDto[],
): YearGroup[] {
  const sorted = [...items].sort((a, b) => {
    const byDate = b.eventDate.localeCompare(a.eventDate);
    if (byDate !== 0) {
      return byDate;
    }
    return b.createdAt.localeCompare(a.createdAt);
  });

  const yearMap = new Map<string, Map<string, MonthGroup>>();

  for (const item of sorted) {
    const parts = item.eventDate.split('-');
    const year = parts[0] ?? 'Outros';
    const rawMonth = Number(parts[1] ?? 1);
    const monthIndex =
      Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12
        ? rawMonth - 1
        : 0;
    const monthKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    const monthLabel = MONTH_NAMES_PT_BR[monthIndex] ?? 'Janeiro';

    let monthMap = yearMap.get(year);
    if (!monthMap) {
      monthMap = new Map<string, MonthGroup>();
      yearMap.set(year, monthMap);
    }

    let group = monthMap.get(monthKey);
    if (!group) {
      group = { monthKey, monthIndex, monthLabel, items: [] };
      monthMap.set(monthKey, group);
    }

    group.items.push(item);
  }

  return Array.from(yearMap.entries())
    .sort(([yearA], [yearB]) => yearB.localeCompare(yearA))
    .map(([year, monthMap]) => ({
      year,
      months: Array.from(monthMap.values()).sort(
        (a, b) => b.monthIndex - a.monthIndex,
      ),
    }));
}

export function TimelineSection() {
  const [items, setItems] = useState<TimelineItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [filter, setFilter] = useState<VisibilityFilter>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TimelineFormState>(emptyFormState);
  const [formError, setFormError] = useState<string | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [saving, setSaving] = useState(false);

  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
    null,
  );
  const [lightbox, setLightbox] = useState<{
    photos: readonly LightboxPhoto[];
    index: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadTimeline = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const data = await apiFetch<{ items: TimelineItemDto[] }>('/api/timeline');
      setItems(data.items);
    } catch (err) {
      setLoadError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar a linha do tempo agora.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTimeline();
  }, [loadTimeline]);

  const filteredItems = useMemo(() => {
    if (filter === 'public') {
      return items.filter((item) => item.isPublic);
    }
    if (filter === 'private') {
      return items.filter((item) => !item.isPublic);
    }
    return items;
  }, [filter, items]);

  const groupedYears = useMemo(
    () => groupItemsByYearAndMonth(filteredItems),
    [filteredItems],
  );

  function openCreateForm() {
    setFormError(null);
    setEditingId(null);
    setForm(emptyFormState());
    setFormOpen(true);
  }

  function openEditForm(item: TimelineItemDto) {
    setFormError(null);
    setEditingId(item.id);
    setConfirmingDeleteId(null);
    setForm({
      title: item.title,
      eventDate: item.eventDate,
      locationName: item.locationName ?? '',
      description: item.description ?? '',
      isPublic: item.isPublic,
      media: [...item.media],
    });
    setFormOpen(true);
  }

  function closeForm() {
    setFormError(null);
    setFormOpen(false);
    setEditingId(null);
    setForm(emptyFormState());
  }

  async function handleSelectPhotos(event: ChangeEvent<HTMLInputElement>) {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) {
      return;
    }
    const files = Array.from(fileList);
    event.target.value = '';

    const remaining = MAX_TIMELINE_PHOTOS - form.media.length;
    if (remaining <= 0) {
      setFormError(`Limite máximo de ${MAX_TIMELINE_PHOTOS} fotos por marco.`);
      return;
    }

    const toUpload = files.slice(0, remaining);
    setFormError(null);
    setUploadingMedia(true);
    try {
      const results = await Promise.allSettled(
        toUpload.map((file) => apiUploadImage(file, 'timeline')),
      );
      const succeeded: MediaAttachment[] = [];
      let failedCount = 0;
      let firstError: unknown = null;

      for (const result of results) {
        if (result.status === 'fulfilled') {
          succeeded.push({
            id: result.value.id,
            url: result.value.url,
            width: result.value.width,
            height: result.value.height,
          });
        } else {
          failedCount += 1;
          if (firstError === null) {
            firstError = result.reason;
          }
        }
      }

      if (succeeded.length > 0) {
        setForm((prev) => ({ ...prev, media: [...prev.media, ...succeeded] }));
      }

      if (failedCount > 0) {
        if (succeeded.length > 0) {
          setFormError(
            `${
              failedCount === 1
                ? '1 foto falhou'
                : `${failedCount} fotos falharam`
            } ao enviar (${succeeded.length} ${
              succeeded.length === 1 ? 'adicionada' : 'adicionadas'
            }).`,
          );
        } else if (failedCount === 1 && firstError instanceof ApiError) {
          setFormError(firstError.message);
        } else {
          setFormError(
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = form.title.trim();
    if (!title) {
      setFormError('Informe um título para o marco.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.eventDate)) {
      setFormError('Informe uma data válida no formato AAAA-MM-DD.');
      return;
    }

    const description = form.description.trim() || null;
    const locationName = form.locationName.trim() || null;
    const mediaIds = form.media.map((m) => m.id);

    setFormError(null);
    setSaving(true);
    try {
      if (editingId) {
        const updated = await apiFetch<TimelineItemDto>(
          `/api/timeline/${editingId}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              title,
              description,
              eventDate: form.eventDate,
              locationName,
              mediaIds,
              isPublic: form.isPublic,
            }),
          },
        );
        setItems((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item)),
        );
      } else {
        const created = await apiFetch<TimelineItemDto>('/api/timeline', {
          method: 'POST',
          body: JSON.stringify({
            title,
            description,
            eventDate: form.eventDate,
            locationName,
            mediaIds,
            isPublic: form.isPublic,
          }),
        });
        setItems((prev) => [created, ...prev]);
        if (
          (filter === 'public' && !created.isPublic) ||
          (filter === 'private' && created.isPublic)
        ) {
          setFilter('all');
        }
      }
      closeForm();
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar o marco agora.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleVisibility(item: TimelineItemDto) {
    setActionError(null);
    setBusyItemId(item.id);
    try {
      const updated = await apiFetch<TimelineItemDto>(
        `/api/timeline/${item.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ isPublic: !item.isPublic }),
        },
      );
      setItems((prev) =>
        prev.map((existing) =>
          existing.id === updated.id ? updated : existing,
        ),
      );
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível alterar a visibilidade do marco.',
      );
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleDelete(item: TimelineItemDto) {
    setActionError(null);
    setBusyItemId(item.id);
    try {
      await apiFetch<{ ok: boolean }>(`/api/timeline/${item.id}`, {
        method: 'DELETE',
      });
      setItems((prev) => prev.filter((existing) => existing.id !== item.id));
      setConfirmingDeleteId(null);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir o marco.',
      );
    } finally {
      setBusyItemId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="font-display m-0 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--nos-ink-primary)]">
            Linha do tempo
          </h2>
          <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
            Nossa linha do tempo compartilhada, organizada por ano e mês.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="nos-btn-primary w-full sm:w-auto"
        >
          <Plus size={18} strokeWidth={2} aria-hidden="true" />
          <span>Novo marco</span>
        </button>
      </div>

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
            onClick={() => void loadTimeline()}
            className="nos-btn-secondary px-3 text-[13px]"
          >
            Tentar novamente
          </button>
        </div>
      ) : null}

      {formOpen ? (
        <section
          aria-label={editingId ? 'Editar marco' : 'Novo marco'}
          className="nos-card p-4 sm:p-5"
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
                {editingId ? 'Editar marco' : 'Registrar novo marco'}
              </h3>
              <button
                type="button"
                onClick={closeForm}
                aria-label="Fechar formulário de marco"
                className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)]"
              >
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="timeline-title"
                className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
              >
                Título
              </label>
              <input
                id="timeline-title"
                type="text"
                maxLength={120}
                value={form.title}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="Ex: Nosso primeiro fim de semana fora"
                className="nos-input"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="timeline-date"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Data do marco
                </label>
                <input
                  id="timeline-date"
                  type="date"
                  value={form.eventDate}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, eventDate: e.target.value }))
                  }
                  className="nos-input tabular-nums-nos"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="timeline-location"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Local
                </label>
                <input
                  id="timeline-location"
                  type="text"
                  maxLength={120}
                  value={form.locationName}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      locationName: e.target.value,
                    }))
                  }
                  placeholder="Opcional"
                  className="nos-input"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="timeline-description"
                className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
              >
                Descrição
              </label>
              <textarea
                id="timeline-description"
                maxLength={2000}
                rows={3}
                value={form.description}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, description: e.target.value }))
                }
                placeholder="Conte como foi esse momento..."
                className="nos-input min-h-[88px] resize-y"
              />
            </div>

            {form.media.length > 0 ? (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {form.media.map((mediaItem) => (
                  <div
                    key={mediaItem.id}
                    className="relative overflow-hidden rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)]"
                  >
                    <img
                      src={mediaItem.url}
                      alt="Prévia da foto do marco"
                      className="aspect-square w-full object-cover"
                    />
                    <button
                      type="button"
                      aria-label="Remover foto do marco"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          media: prev.media.filter((m) => m.id !== mediaItem.id),
                        }))
                      }
                      className="absolute top-1 right-1 inline-flex h-11 w-11 items-center justify-center rounded-full border border-[rgba(255,255,255,0.2)] bg-[rgba(5,5,7,0.82)] text-[var(--nos-ink-primary)]"
                    >
                      <X size={16} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </div>
                ))}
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

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border-subtle)] pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(e) => void handleSelectPhotos(e)}
                  className="sr-only"
                  aria-label="Selecionar fotos para o marco"
                />
                <button
                  type="button"
                  disabled={
                    uploadingMedia || form.media.length >= MAX_TIMELINE_PHOTOS
                  }
                  onClick={() => fileInputRef.current?.click()}
                  className="nos-btn-secondary px-3 text-[13px]"
                >
                  <ImagePlus size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>{uploadingMedia ? 'Enviando...' : 'Fotos'}</span>
                </button>

                <button
                  type="button"
                  aria-pressed={form.isPublic}
                  onClick={() =>
                    setForm((prev) => ({ ...prev, isPublic: !prev.isPublic }))
                  }
                  className={[
                    'inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border px-3 text-[13px] font-medium transition-colors motion-reduce:transition-none',
                    form.isPublic
                      ? 'border-[rgba(56,189,248,0.36)] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]'
                      : 'border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)]',
                  ].join(' ')}
                >
                  {form.isPublic ? (
                    <Globe size={15} strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Lock size={15} strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <span>
                    {form.isPublic ? 'Público na vitrine' : 'Apenas privado'}
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeForm}
                  className="nos-btn-secondary px-4 text-[14px]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingMedia}
                  className="nos-btn-primary"
                >
                  {saving
                    ? 'Salvando...'
                    : editingId
                      ? 'Salvar alterações'
                      : 'Criar marco'}
                </button>
              </div>
            </div>
          </form>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="tabular-nums-nos text-[13px] text-[var(--nos-ink-secondary)]">
          {loading
            ? 'Carregando marcos...'
            : `${filteredItems.length} ${filteredItems.length === 1 ? 'marco' : 'marcos'}`}
        </span>

        <div
          role="group"
          aria-label="Filtrar marcos"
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
                'min-h-[44px] rounded-[9px] px-3 text-[13px] font-medium transition-colors motion-reduce:transition-none',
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
        <div className="nos-card flex flex-col gap-3 p-6 text-[14px] text-[var(--nos-ink-secondary)]">
          Carregando linha do tempo...
        </div>
      ) : loadError && items.length === 0 ? null : groupedYears.length > 0 ? (
        <div className="flex flex-col gap-8">
          {groupedYears.map((yearGroup) => (
            <section
              key={yearGroup.year}
              aria-label={`Ano ${yearGroup.year}`}
              className="flex flex-col gap-5"
            >
              <div className="flex items-center gap-3">
                <h2 className="font-display tabular-nums-nos m-0 text-[24px] font-semibold tracking-[-0.02em] text-[var(--nos-ink-primary)]">
                  {yearGroup.year}
                </h2>
                <div
                  aria-hidden="true"
                  className="h-px flex-1 bg-[var(--nos-border-subtle)]"
                />
              </div>

              <div className="flex flex-col gap-6">
                {yearGroup.months.map((monthGroup) => (
                  <div
                    key={monthGroup.monthKey}
                    className="flex flex-col gap-3"
                  >
                    <h3 className="m-0 text-[13px] font-semibold tracking-[0.04em] text-[var(--nos-blue-text)] uppercase">
                      {monthGroup.monthLabel}
                    </h3>

                    <ol className="m-0 flex list-none flex-col gap-4 border-l border-[var(--nos-border-subtle)] p-0 pl-4 sm:pl-5">
                      {monthGroup.items.map((item) => {
                        const photos: LightboxPhoto[] = item.media.map(
                          (m, idx) => ({
                            id: m.id,
                            url: m.url,
                            alt: `Foto ${idx + 1} de ${item.title}`,
                          }),
                        );
                        const busy = busyItemId === item.id;
                        const confirmingDelete = confirmingDeleteId === item.id;

                        return (
                          <li key={item.id} className="relative">
                            <span
                              aria-hidden="true"
                              className={[
                                'absolute -left-[21px] top-6 h-2.5 w-2.5 rounded-full border border-[var(--nos-canvas)] sm:-left-[25px]',
                                item.isPublic
                                  ? 'bg-[var(--nos-pink)]'
                                  : 'bg-[var(--nos-blue)]',
                              ].join(' ')}
                            />

                            <article className="nos-card flex flex-col gap-3.5 p-4 sm:p-5">
                              <header className="flex flex-wrap items-start justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="tabular-nums-nos inline-flex items-center gap-1.5 rounded-full bg-[var(--nos-blue-soft)] px-2.5 py-1 text-[12px] font-medium text-[var(--nos-blue-text)]">
                                    <Calendar
                                      size={13}
                                      strokeWidth={1.75}
                                      aria-hidden="true"
                                    />
                                    <span>
                                      {formatIsoDatePtBr(item.eventDate)}
                                    </span>
                                  </span>
                                  <span className="text-[12px] text-[var(--nos-ink-secondary)]">
                                    Por {item.author.displayName}
                                  </span>
                                </div>

                                <span
                                  className={
                                    item.isPublic
                                      ? 'inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--nos-blue-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-blue-text)]'
                                      : 'inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-ink-secondary)]'
                                  }
                                >
                                  {item.isPublic ? (
                                    <Globe
                                      size={12}
                                      strokeWidth={1.75}
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Lock
                                      size={12}
                                      strokeWidth={1.75}
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>
                                    {item.isPublic ? 'Público' : 'Privado'}
                                  </span>
                                </span>
                              </header>

                              <div className="flex flex-col gap-1.5">
                                <h4 className="font-display m-0 text-[18px] font-semibold leading-[1.3] tracking-[-0.01em] text-[var(--nos-ink-primary)]">
                                  {item.title}
                                </h4>
                                {item.description ? (
                                  <p className="m-0 whitespace-pre-wrap text-[14px] leading-[1.55] text-[var(--nos-ink-secondary)]">
                                    {item.description}
                                  </p>
                                ) : null}
                                {item.locationName ? (
                                  <p className="m-0 mt-1 inline-flex items-center gap-1.5 text-[13px] text-[var(--nos-blue-text)]">
                                    <MapPin
                                      size={14}
                                      strokeWidth={1.75}
                                      aria-hidden="true"
                                    />
                                    <span>{item.locationName}</span>
                                  </p>
                                ) : null}
                              </div>

                              {photos.length > 0 ? (
                                <div
                                  className={
                                    photos.length === 1
                                      ? 'grid grid-cols-1 pt-1'
                                      : 'grid grid-cols-2 gap-2 pt-1'
                                  }
                                >
                                  {photos.map((photo, idx) => (
                                    <button
                                      key={photo.id}
                                      type="button"
                                      onClick={() =>
                                        setLightbox({ photos, index: idx })
                                      }
                                      aria-label={`Ampliar foto ${idx + 1} de ${item.title}`}
                                      className="overflow-hidden rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-0"
                                    >
                                      <img
                                        src={photo.url}
                                        alt={photo.alt}
                                        className={
                                          photos.length === 1
                                            ? 'max-h-[360px] w-full object-cover'
                                            : 'aspect-square w-full object-cover'
                                        }
                                      />
                                    </button>
                                  ))}
                                </div>
                              ) : null}

                              <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border-subtle)] pt-3">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleToggleVisibility(item)
                                  }
                                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] px-3 text-[12px] font-medium text-[var(--nos-ink-primary)] transition-colors hover:border-[rgba(255,255,255,0.22)] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
                                >
                                  {item.isPublic ? (
                                    <>
                                      <Lock
                                        size={14}
                                        strokeWidth={1.75}
                                        aria-hidden="true"
                                      />
                                      <span>Tornar privado</span>
                                    </>
                                  ) : (
                                    <>
                                      <Globe
                                        size={14}
                                        strokeWidth={1.75}
                                        aria-hidden="true"
                                      />
                                      <span>Tornar público</span>
                                    </>
                                  )}
                                </button>

                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => openEditForm(item)}
                                    aria-label={`Editar marco ${item.title}`}
                                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3 text-[12px] font-medium text-[var(--nos-ink-secondary)] transition-colors hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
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
                                        prev === item.id ? null : item.id,
                                      )
                                    }
                                    aria-label={`Excluir marco ${item.title}`}
                                    className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)] transition-colors hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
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
                                  aria-label="Confirmar exclusão do marco"
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] text-[var(--nos-ink-primary)]"
                                >
                                  <span>Excluir este marco permanentemente?</span>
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
                                      onClick={() => void handleDelete(item)}
                                      className="min-h-[44px] rounded-[10px] bg-[var(--nos-ink-primary)] px-3 text-[12px] font-semibold text-[var(--nos-canvas)] disabled:opacity-45"
                                    >
                                      Confirmar
                                    </button>
                                  </div>
                                </div>
                              ) : null}
                            </article>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <section className="nos-card flex flex-col items-start gap-3 p-6">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]">
            <Calendar size={20} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <h3 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
            {filter === 'public'
              ? 'Nenhum marco público ainda'
              : filter === 'private'
                ? 'Nenhum marco privado ainda'
                : 'Nenhum marco registrado ainda'}
          </h3>
          <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
            {filter === 'all'
              ? 'Registre viagens, encontros e datas marcantes para montar a história do casal em ordem cronológica.'
              : 'Altere o filtro acima ou registre um novo marco.'}
          </p>
        </section>
      )}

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
