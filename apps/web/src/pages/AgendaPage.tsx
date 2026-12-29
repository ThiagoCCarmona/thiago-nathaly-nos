import type {
  AccentColor,
  CalendarCounterMarker,
  CalendarDaySummary,
  CalendarMonthResponseDto,
  CoupleEventDto,
  DayAvailabilityKind,
  GoogleCalendarEventDto,
  GoogleCalendarStatusDto,
} from '@nos/shared';
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Heart,
  Lock,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DateInputBr } from '../components/DateInputBr';
import { GoogleCalendarSettingsCard } from '../components/GoogleCalendarSettingsCard';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';
import { formatIsoDatePtBr, getLocalTodayIsoDate } from '../lib/dates';

const WEEKDAY_HEADERS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const DAY_KIND_LABEL: Record<DayAvailabilityKind, string> = {
  free_all_day: 'Dia inteiro livre',
  free_couple_window: 'Livre na janela',
  couple_event: 'Evento do casal',
  busy: 'Ocupado',
};

interface EventFormState {
  title: string;
  description: string;
  location: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  allDay: boolean;
  linkedIdeaId: string | null;
}

function getBrowserTimezone(): string {
  try {
    return (
      Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo'
    );
  } catch {
    return 'America/Sao_Paulo';
  }
}

function shiftYearMonth(month: string, delta: number): string {
  const year = Number(month.slice(0, 4));
  const monthNum = Number(month.slice(5, 7));
  const shifted = new Date(Date.UTC(year, monthNum - 1 + delta, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
}

function addDaysIsoDate(isoDate: string, days: number): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const next = new Date(
    Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr) + days),
  );
  return next.toISOString().slice(0, 10);
}

function formatMonthHeading(month: string): string {
  const year = Number(month.slice(0, 4));
  const monthNum = Number(month.slice(5, 7));
  const formatted = new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, monthNum - 1, 15)));
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function formatLongDatePtBr(isoDate: string): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const dt = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr), 12));
  const weekday = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    timeZone: 'UTC',
  }).format(dt);
  const capitalized = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return `${capitalized}, ${formatIsoDatePtBr(isoDate)}`;
}

function formatDayAriaDatePtBr(isoDate: string): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const dt = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr), 12));
  return new Intl.DateTimeFormat('pt-BR', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(dt);
}

function buildMonthGridCells(month: string): Array<string | null> {
  const year = Number(month.slice(0, 4));
  const monthNum = Number(month.slice(5, 7));
  const firstWeekday = new Date(Date.UTC(year, monthNum - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const cells: Array<string | null> = [];
  for (let i = 0; i < firstWeekday; i++) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push(`${month}-${String(day).padStart(2, '0')}`);
  }
  return cells;
}

function getZonedDateTimeParts(iso: string, timeZone: string) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(new Date(iso));
  const lookup = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '00';
  const hour = String(Number(lookup('hour')) % 24).padStart(2, '0');
  return {
    date: `${lookup('year')}-${lookup('month')}-${lookup('day')}`,
    time: `${hour}:${lookup('minute')}`,
  };
}

function localDateTimeToIso(isoDate: string, hhmm: string): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const [hStr, minStr] = hhmm.split(':');
  const date = new Date(
    Number(yStr),
    Number(mStr) - 1,
    Number(dStr),
    Number(hStr),
    Number(minStr),
    0,
  );
  return date.toISOString();
}

function formatEventTimeRange(
  event: Pick<CoupleEventDto | GoogleCalendarEventDto, 'startsAt' | 'endsAt' | 'allDay'>,
  timeZone: string,
): string {
  if (event.allDay) {
    return 'Dia inteiro';
  }
  const start = getZonedDateTimeParts(event.startsAt, timeZone);
  const end = getZonedDateTimeParts(event.endsAt, timeZone);
  if (start.date === end.date) {
    return `${start.time}–${end.time}`;
  }
  return `${formatIsoDatePtBr(start.date)} ${start.time} – ${formatIsoDatePtBr(end.date)} ${end.time}`;
}

const COUNTER_DOT_CLASS: Record<AccentColor, string> = {
  pink: 'bg-[var(--nos-pink)]',
  blue: 'bg-[var(--nos-blue)]',
  green: 'bg-[var(--nos-green)]',
};

function describeCounterMarker(marker: CalendarCounterMarker): string {
  const formattedRef = formatIsoDatePtBr(marker.referenceDate);
  if (marker.mode === 'countdown') {
    return `Contagem regressiva · ${formattedRef}`;
  }
  if (marker.mode === 'since_reset') {
    return `Último registro · ${formattedRef}`;
  }
  if (marker.isAnniversary && marker.anniversaryYears && marker.anniversaryYears > 0) {
    return `Aniversário de ${marker.anniversaryYears} ${marker.anniversaryYears === 1 ? 'ano' : 'anos'} · desde ${formattedRef}`;
  }
  return `Início do contador · ${formattedRef}`;
}

function getDayCellClasses(kind: DayAvailabilityKind | undefined, selected: boolean): string {
  const base =
    'relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-[12px] border px-1 py-1.5 text-[14px] font-medium tabular-nums-nos transition-colors motion-reduce:transition-none';
  const selectedRing = selected
    ? ' ring-2 ring-[var(--nos-ink-primary)] ring-offset-1 ring-offset-[var(--nos-surface)]'
    : '';

  if (kind === 'free_all_day') {
    return `${base} border-[rgba(52,211,153,0.60)] bg-[rgba(52,211,153,0.22)] text-[var(--nos-green-text)]${selectedRing}`;
  }
  if (kind === 'free_couple_window') {
    return `${base} border-[rgba(52,211,153,0.32)] bg-[rgba(52,211,153,0.12)] text-[var(--nos-ink-primary)]${selectedRing}`;
  }
  if (kind === 'couple_event') {
    return `${base} border-[rgba(255,77,148,0.55)] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]${selectedRing}`;
  }
  if (kind === 'busy') {
    return `${base} border-[var(--nos-border-subtle)] bg-[rgba(56,189,248,0.08)] text-[var(--nos-ink-secondary)]${selectedRing}`;
  }
  return `${base} border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)]${selectedRing}`;
}

function getDayDotClass(kind: DayAvailabilityKind | undefined): string | null {
  if (kind === 'free_all_day') return 'bg-[var(--nos-green)]';
  if (kind === 'free_couple_window') return 'bg-[rgba(52,211,153,0.65)]';
  if (kind === 'couple_event') return 'bg-[var(--nos-pink)]';
  if (kind === 'busy') return 'bg-[rgba(125,211,252,0.55)]';
  return null;
}

function getDayBadgeClass(kind: DayAvailabilityKind): string {
  if (kind === 'free_all_day') {
    return 'bg-[var(--nos-green)] text-[var(--nos-canvas)]';
  }
  if (kind === 'free_couple_window') {
    return 'border border-[rgba(52,211,153,0.38)] bg-[var(--nos-green-soft)] text-[var(--nos-green-text)]';
  }
  if (kind === 'couple_event') {
    return 'border border-[rgba(255,77,148,0.45)] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]';
  }
  return 'border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-blue-text)]';
}

function emptyEventForm(
  date: string,
  prefillTitle = '',
  linkedIdeaId: string | null = null,
): EventFormState {
  return {
    title: prefillTitle,
    description: '',
    location: '',
    startDate: date,
    startTime: '19:00',
    endDate: date,
    endTime: '21:00',
    allDay: false,
    linkedIdeaId,
  };
}

export function AgendaPage({
  redirectToUrl,
}: {
  redirectToUrl?: (url: string) => void;
} = {}) {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const todayIso = useMemo(() => getLocalTodayIsoDate(), []);
  const timezone = useMemo(() => getBrowserTimezone(), []);

  const [month, setMonth] = useState(() => todayIso.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(() => todayIso);

  const [monthData, setMonthData] = useState<CalendarMonthResponseDto | null>(
    null,
  );
  const [monthLoading, setMonthLoading] = useState(true);
  const [monthError, setMonthError] = useState<string | null>(null);

  const [googleStatus, setGoogleStatus] =
    useState<GoogleCalendarStatusDto | null>(null);
  const [googleLoading, setGoogleLoading] = useState(true);
  const [googleError, setGoogleError] = useState<string | null>(null);

  const [manualBusyPending, setManualBusyPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [syncWarnings, setSyncWarnings] = useState<string[]>([]);

  const [composerOpen, setComposerOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CoupleEventDto | null>(null);
  const [form, setForm] = useState<EventFormState>(() =>
    emptyEventForm(todayIso),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [savingEvent, setSavingEvent] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const monthRef = useRef(month);
  monthRef.current = month;
  const monthSeqRef = useRef(0);
  const statusSeqRef = useRef(0);
  const appliedIdeaPrefillRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      monthSeqRef.current += 1;
      statusSeqRef.current += 1;
    };
  }, []);

  const loadMonth = useCallback(
    async (targetMonth: string, refresh = false) => {
      if (monthRef.current !== targetMonth) {
        return;
      }
      const seq = ++monthSeqRef.current;
      setMonthError(null);
      setMonthLoading(true);
      try {
        const params = new URLSearchParams({
          month: targetMonth,
          tz: timezone,
          refresh: refresh ? '1' : '0',
        });
        const data = await apiFetch<CalendarMonthResponseDto>(
          `/api/calendar/month?${params.toString()}`,
        );
        if (
          !mountedRef.current ||
          seq !== monthSeqRef.current ||
          monthRef.current !== targetMonth
        ) {
          return;
        }
        setMonthData(data);
        setMonthError(null);
      } catch (err) {
        if (
          !mountedRef.current ||
          seq !== monthSeqRef.current ||
          monthRef.current !== targetMonth
        ) {
          return;
        }
        setMonthData(null);
        setMonthError(
          err instanceof ApiError
            ? err.message
            : 'Não foi possível carregar a agenda agora.',
        );
      } finally {
        if (
          mountedRef.current &&
          seq === monthSeqRef.current &&
          monthRef.current === targetMonth
        ) {
          setMonthLoading(false);
        }
      }
    },
    [timezone],
  );

  const loadGoogleStatus = useCallback(async () => {
    const seq = ++statusSeqRef.current;
    setGoogleError(null);
    setGoogleLoading(true);
    try {
      const data = await apiFetch<GoogleCalendarStatusDto>(
        '/api/calendar/google/status',
      );
      if (!mountedRef.current || seq !== statusSeqRef.current) return;
      setGoogleStatus(data);
      setGoogleError(null);
    } catch (err) {
      if (!mountedRef.current || seq !== statusSeqRef.current) return;
      setGoogleStatus(null);
      setGoogleError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar o status do Google Agenda.',
      );
    } finally {
      if (mountedRef.current && seq === statusSeqRef.current) {
        setGoogleLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadMonth(month, false);
  }, [month, loadMonth]);

  useEffect(() => {
    void loadGoogleStatus();
  }, [loadGoogleStatus]);

  // Handle ?ideaId=...&ideaTitle=... prefill once per unique deep link
  const ideaIdParam = searchParams.get('ideaId');
  const ideaTitleParam = searchParams.get('ideaTitle');
  useEffect(() => {
    if (!ideaIdParam && !ideaTitleParam) {
      return;
    }
    const key = `${ideaIdParam ?? ''}|${ideaTitleParam ?? ''}`;
    if (appliedIdeaPrefillRef.current === key) {
      return;
    }
    appliedIdeaPrefillRef.current = key;
    setEditingEvent(null);
    setFormError(null);
    setForm(
      emptyEventForm(selectedDate, ideaTitleParam ?? '', ideaIdParam || null),
    );
    setComposerOpen(true);
  }, [ideaIdParam, ideaTitleParam, selectedDate]);

  const googleParam = searchParams.get('google');
  const googleBanner: 'connected' | 'error' | null =
    googleParam === 'connected' || googleParam === 'error' ? googleParam : null;

  function dismissGoogleBanner() {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('google');
        return next;
      },
      { replace: true },
    );
  }

  function clearIdeaParams() {
    if (!searchParams.get('ideaId') && !searchParams.get('ideaTitle')) {
      return;
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('ideaId');
        next.delete('ideaTitle');
        return next;
      },
      { replace: true },
    );
  }

  function handleChangeMonth(delta: number) {
    const nextMonth = shiftYearMonth(monthRef.current, delta);
    monthRef.current = nextMonth;
    setMonth(nextMonth);
    setConfirmDeleteId(null);
    setSelectedDate(
      nextMonth === todayIso.slice(0, 7) ? todayIso : `${nextMonth}-01`,
    );
  }

  function openNewEventComposer() {
    setEditingEvent(null);
    setFormError(null);
    setForm(emptyEventForm(selectedDate));
    setComposerOpen(true);
  }

  function openEditEventComposer(event: CoupleEventDto) {
    setEditingEvent(event);
    setFormError(null);
    setConfirmDeleteId(null);
    const activeTz = monthData?.timezone ?? timezone;
    if (event.allDay) {
      const startDate = event.startsAt.slice(0, 10);
      const endExclusive = event.endsAt.slice(0, 10);
      const inclusiveCandidate = addDaysIsoDate(endExclusive, -1);
      const endDate =
        inclusiveCandidate < startDate ? startDate : inclusiveCandidate;
      setForm({
        title: event.title,
        description: event.description ?? '',
        location: event.location ?? '',
        startDate,
        startTime: '00:00',
        endDate,
        endTime: '23:59',
        allDay: true,
        linkedIdeaId: event.linkedIdeaId,
      });
    } else {
      const start = getZonedDateTimeParts(event.startsAt, activeTz);
      const end = getZonedDateTimeParts(event.endsAt, activeTz);
      setForm({
        title: event.title,
        description: event.description ?? '',
        location: event.location ?? '',
        startDate: start.date,
        startTime: start.time,
        endDate: end.date,
        endTime: end.time,
        allDay: false,
        linkedIdeaId: event.linkedIdeaId,
      });
    }
    setComposerOpen(true);
  }

  function closeComposer() {
    setComposerOpen(false);
    setEditingEvent(null);
    setFormError(null);
    clearIdeaParams();
  }

  async function handleSubmitEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = form.title.trim();
    if (!title) {
      setFormError('Informe um título para o evento.');
      return;
    }

    if (form.allDay && form.endDate < form.startDate) {
      setFormError('A data de término não pode ser anterior ao início.');
      return;
    }

    const startsAt = form.allDay
      ? `${form.startDate}T00:00:00.000Z`
      : localDateTimeToIso(form.startDate, form.startTime);
    const endsAt = form.allDay
      ? `${addDaysIsoDate(form.endDate, 1)}T00:00:00.000Z`
      : localDateTimeToIso(form.endDate, form.endTime);

    if (Date.parse(endsAt) <= Date.parse(startsAt)) {
      setFormError('O término deve ser posterior ao início.');
      return;
    }

    const payload = {
      title,
      description: form.description.trim() || null,
      location: form.location.trim() || null,
      startsAt,
      endsAt,
      allDay: form.allDay,
      linkedIdeaId: form.linkedIdeaId,
    };

    setFormError(null);
    setActionError(null);
    setSavingEvent(true);
    try {
      const result = editingEvent
        ? await apiFetch<{ event: CoupleEventDto; syncWarnings: string[] }>(
            `/api/calendar/events/${editingEvent.id}`,
            {
              method: 'PATCH',
              body: JSON.stringify(payload),
            },
          )
        : await apiFetch<{ event: CoupleEventDto; syncWarnings: string[] }>(
            '/api/calendar/events',
            {
              method: 'POST',
              body: JSON.stringify(payload),
            },
          );

      if (!mountedRef.current) return;
      setSyncWarnings(result.syncWarnings);
      setComposerOpen(false);
      setEditingEvent(null);
      clearIdeaParams();
      await loadMonth(monthRef.current, false);
    } catch (err) {
      if (!mountedRef.current) return;
      setFormError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar o evento agora.',
      );
    } finally {
      if (mountedRef.current) {
        setSavingEvent(false);
      }
    }
  }

  async function handleDeleteEvent(eventId: string) {
    setActionError(null);
    setDeletingId(eventId);
    try {
      const result = await apiFetch<{ ok: true; syncWarnings: string[] }>(
        `/api/calendar/events/${eventId}`,
        { method: 'DELETE' },
      );
      if (!mountedRef.current) return;
      setConfirmDeleteId(null);
      setSyncWarnings(result.syncWarnings);
      await loadMonth(monthRef.current, false);
    } catch (err) {
      if (!mountedRef.current) return;
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir o evento agora.',
      );
    } finally {
      if (mountedRef.current) {
        setDeletingId(null);
      }
    }
  }

  async function handleToggleManualBusy(isCurrentlyMine: boolean) {
    setActionError(null);
    setManualBusyPending(true);
    try {
      if (isCurrentlyMine) {
        await apiFetch(`/api/calendar/manual-busy/${selectedDate}`, {
          method: 'DELETE',
        });
      } else {
        await apiFetch(`/api/calendar/manual-busy/${selectedDate}`, {
          method: 'PUT',
          body: JSON.stringify({ note: null }),
        });
      }
      if (!mountedRef.current) return;
      await loadMonth(monthRef.current, false);
    } catch (err) {
      if (!mountedRef.current) return;
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar o bloqueio manual do dia.',
      );
    } finally {
      if (mountedRef.current) {
        setManualBusyPending(false);
      }
    }
  }

  const activeMonthData = monthData?.month === month ? monthData : null;

  const dayMap = useMemo(() => {
    const map = new Map<string, CalendarDaySummary>();
    for (const day of activeMonthData?.days ?? []) {
      map.set(day.date, day);
    }
    return map;
  }, [activeMonthData]);

  const gridCells = useMemo(() => buildMonthGridCells(month), [month]);
  const selectedDay = dayMap.get(selectedDate) ?? null;
  const isManualBusyByMe = Boolean(
    user && selectedDay?.manualBusyBy.includes(user.username),
  );
  const activeTimezone = activeMonthData?.timezone ?? timezone;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <Link
          to="/app/hub"
          className="inline-flex min-h-[44px] w-fit items-center gap-1.5 rounded-[12px] px-1 text-[14px] font-medium text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]"
        >
          <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>Voltar ao Hub</span>
        </Link>
        <div className="flex flex-col gap-1">
          <h1 className="font-display m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
            Agenda
          </h1>
          <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
            Disponibilidade em comum, eventos do casal e integração com o Google Agenda.
          </p>
        </div>
      </header>

      {googleBanner === 'connected' ? (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-[14px] border border-[rgba(52,211,153,0.42)] bg-[var(--nos-green-soft)] px-4 py-3 text-[14px] text-[var(--nos-green-text)]"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2
              size={18}
              strokeWidth={1.75}
              aria-hidden="true"
              className="mt-0.5 shrink-0"
            />
            <span>Google Agenda conectado com sucesso.</span>
          </div>
          <button
            type="button"
            onClick={dismissGoogleBanner}
            aria-label="Fechar aviso"
            className="inline-flex min-h-[44px] min-w-[44px] -my-2 -mr-2 items-center justify-center rounded-[10px] hover:bg-[rgba(255,255,255,0.08)]"
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {googleBanner === 'error' ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-[14px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-4 py-3 text-[14px] text-[var(--nos-ink-primary)]"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle
              size={18}
              strokeWidth={1.75}
              aria-hidden="true"
              className="mt-0.5 shrink-0"
            />
            <span>
              Não foi possível concluir a conexão com o Google Agenda. Tente novamente.
            </span>
          </div>
          <button
            type="button"
            onClick={dismissGoogleBanner}
            aria-label="Fechar aviso"
            className="inline-flex min-h-[44px] min-w-[44px] -my-2 -mr-2 items-center justify-center rounded-[10px] hover:bg-[rgba(255,255,255,0.08)]"
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {syncWarnings.length > 0 ? (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-[14px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-4 py-3 text-[14px] text-[var(--nos-ink-primary)]"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle
              size={18}
              strokeWidth={1.75}
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-[var(--nos-blue-text)]"
            />
            <ul className="m-0 list-none space-y-1 p-0">
              {syncWarnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={() => setSyncWarnings([])}
            aria-label="Fechar avisos de sincronização"
            className="inline-flex min-h-[44px] min-w-[44px] -my-2 -mr-2 items-center justify-center rounded-[10px] hover:bg-[rgba(255,255,255,0.08)]"
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {actionError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-3 text-[14px] leading-[1.4] text-[var(--nos-ink-primary)]"
        >
          <AlertCircle
            size={18}
            strokeWidth={1.75}
            aria-hidden="true"
            className="mt-0.5 shrink-0"
          />
          <span>{actionError}</span>
        </div>
      ) : null}

      <section
        aria-label="Calendário mensal"
        className="nos-card flex flex-col gap-4 px-2.5 py-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleChangeMonth(-1)}
              aria-label="Mês anterior"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-primary)] hover:border-[rgba(255,255,255,0.22)]"
            >
              <ChevronLeft size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <h2 className="font-display tabular-nums-nos m-0 min-w-[156px] text-center text-[18px] font-semibold tracking-[-0.01em] text-[var(--nos-ink-primary)]">
              {formatMonthHeading(month)}
            </h2>
            <button
              type="button"
              onClick={() => handleChangeMonth(1)}
              aria-label="Próximo mês"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-primary)] hover:border-[rgba(255,255,255,0.22)]"
            >
              <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            disabled={monthLoading}
            onClick={() => void loadMonth(month, true)}
            className="nos-btn-secondary px-3.5 text-[13px]"
          >
            <RefreshCw
              size={15}
              strokeWidth={1.75}
              aria-hidden="true"
              className={
                monthLoading ? 'animate-spin motion-reduce:animate-none' : ''
              }
            />
            <span>Atualizar disponibilidade</span>
          </button>
        </div>

        <ul
          aria-label="Legenda de disponibilidade"
          className="m-0 flex list-none flex-wrap gap-x-4 gap-y-2 p-0 text-[12px] text-[var(--nos-ink-secondary)]"
        >
          <li className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full bg-[var(--nos-green)]"
            />
            <span>Dia inteiro livre</span>
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full border border-[rgba(52,211,153,0.65)] bg-[rgba(52,211,153,0.22)]"
            />
            <span>Livre na janela</span>
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full bg-[var(--nos-pink)]"
            />
            <span>Evento do casal</span>
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full bg-[rgba(125,211,252,0.55)]"
            />
            <span>Ocupado</span>
          </li>
          <li className="inline-flex items-center gap-1.5">
            <Sparkles
              size={12}
              strokeWidth={2}
              aria-hidden="true"
              className="text-[var(--nos-blue-text)]"
            />
            <span>Feriado</span>
          </li>
          <li className="inline-flex items-center gap-1.5">
            <Heart
              size={12}
              strokeWidth={2}
              aria-hidden="true"
              className="text-[var(--nos-pink-text)]"
            />
            <span>Contador</span>
          </li>
        </ul>

        {activeMonthData && activeMonthData.googleWarnings.length > 0 ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(250,250,252,0.24)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] text-[var(--nos-ink-primary)]"
          >
            <AlertCircle
              size={16}
              strokeWidth={1.75}
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-[var(--nos-blue-text)]"
            />
            <ul className="m-0 list-none space-y-0.5 p-0">
              {activeMonthData.googleWarnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {monthError && !activeMonthData ? (
          <div className="flex flex-col gap-3 py-2">
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-3 text-[14px] leading-[1.4] text-[var(--nos-ink-primary)]"
            >
              <AlertCircle
                size={18}
                strokeWidth={1.75}
                aria-hidden="true"
                className="mt-0.5 shrink-0"
              />
              <span>{monthError}</span>
            </div>
            <div>
              <button
                type="button"
                onClick={() => void loadMonth(month, false)}
                className="nos-btn-secondary"
              >
                Tentar novamente
              </button>
            </div>
          </div>
        ) : !activeMonthData ? (
          <p
            role="status"
            className="m-0 py-8 text-center text-[14px] text-[var(--nos-ink-secondary)]"
          >
            Carregando agenda do mês...
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            <div
              aria-hidden="true"
              className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-[var(--nos-ink-secondary)] sm:gap-1.5"
            >
              {WEEKDAY_HEADERS.map((label) => (
                <span key={label} className="py-1">
                  {label}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
              {gridCells.map((isoDate, idx) => {
                if (!isoDate) {
                  return <div key={`empty-${idx}`} aria-hidden="true" />;
                }
                const summary = dayMap.get(isoDate);
                const isSelected = selectedDate === isoDate;
                const dayNumber = Number(isoDate.slice(8, 10));
                const dotClass = getDayDotClass(summary?.kind);
                const hasHoliday = (summary?.holidays?.length ?? 0) > 0;
                const hasCounter = (summary?.counters?.length ?? 0) > 0;
                const ariaKind = summary
                  ? ` — ${DAY_KIND_LABEL[summary.kind]}`
                  : '';
                const ariaHoliday = hasHoliday
                  ? ` — Feriado: ${summary!.holidays.map((h) => h.name).join(', ')}`
                  : '';
                const ariaCounter = hasCounter
                  ? ` — Contador: ${summary!.counters.map((c) => c.title).join(', ')}`
                  : '';

                return (
                  <button
                    key={isoDate}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${formatDayAriaDatePtBr(isoDate)}${ariaKind}${ariaHoliday}${ariaCounter}`}
                    onClick={() => {
                      setSelectedDate(isoDate);
                      setConfirmDeleteId(null);
                    }}
                    className={getDayCellClasses(summary?.kind, isSelected)}
                  >
                    <span>{dayNumber}</span>
                    <span
                      aria-hidden="true"
                      className="flex h-2 items-center justify-center gap-0.5"
                    >
                      {dotClass ? (
                        <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                      ) : null}
                      {hasHoliday ? (
                        <Sparkles
                          size={10}
                          strokeWidth={2.25}
                          className="text-[var(--nos-blue-text)]"
                        />
                      ) : null}
                      {hasCounter ? (
                        <Heart
                          size={10}
                          strokeWidth={2.25}
                          className="text-[var(--nos-pink-text)]"
                        />
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {composerOpen ? (
        <section
          aria-label={editingEvent ? 'Editar evento' : 'Novo evento'}
          className="nos-card flex flex-col gap-4 p-5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
                {editingEvent ? 'Editar evento' : 'Novo evento do casal'}
              </h2>
              {form.linkedIdeaId ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-full bg-[var(--nos-pink-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--nos-pink-text)]">
                    Ideia vinculada
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({ ...prev, linkedIdeaId: null }))
                    }
                    className="inline-flex min-h-[44px] items-center rounded-[10px] px-2 text-[12px] font-medium text-[var(--nos-ink-secondary)] underline hover:text-[var(--nos-ink-primary)]"
                  >
                    Desvincular
                  </button>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={closeComposer}
              aria-label="Fechar formulário"
              className="inline-flex min-h-[44px] min-w-[44px] -mt-1 -mr-1 items-center justify-center rounded-[12px] text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)]"
            >
              <X size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>

          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-3 text-[14px] text-[var(--nos-ink-primary)]"
            >
              <AlertCircle
                size={18}
                strokeWidth={1.75}
                aria-hidden="true"
                className="mt-0.5 shrink-0"
              />
              <span>{formError}</span>
            </div>
          ) : null}

          <form
            onSubmit={(e) => void handleSubmitEvent(e)}
            className="flex flex-col gap-3.5"
          >
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="event-title"
                className="text-[13px] font-medium text-[var(--nos-ink-secondary)]"
              >
                Título
              </label>
              <input
                id="event-title"
                type="text"
                required
                maxLength={120}
                value={form.title}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="Ex: Jantar Italiano"
                className="nos-input"
              />
            </div>

            <label className="inline-flex min-h-[44px] w-fit cursor-pointer items-center gap-2.5 text-[14px] text-[var(--nos-ink-primary)]">
              <input
                type="checkbox"
                checked={form.allDay}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, allDay: e.target.checked }))
                }
                className="h-4 w-4 accent-[var(--nos-pink)]"
              />
              <span>Dia inteiro</span>
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="event-start-date"
                  className="text-[13px] font-medium text-[var(--nos-ink-secondary)]"
                >
                  Data de início
                </label>
                <DateInputBr
                  id="event-start-date"
                  required
                  value={form.startDate}
                  onChange={(next) =>
                    setForm((prev) => ({
                      ...prev,
                      startDate: next,
                      endDate:
                        next && prev.endDate < next ? next : prev.endDate,
                    }))
                  }
                />
              </div>

              {!form.allDay ? (
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="event-start-time"
                    className="text-[13px] font-medium text-[var(--nos-ink-secondary)]"
                  >
                    Hora de início
                  </label>
                  <input
                    id="event-start-time"
                    type="time"
                    required
                    value={form.startTime}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        startTime: e.target.value,
                      }))
                    }
                    className="nos-input tabular-nums-nos"
                  />
                </div>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="event-end-date"
                  className="text-[13px] font-medium text-[var(--nos-ink-secondary)]"
                >
                  Data de término
                </label>
                <DateInputBr
                  id="event-end-date"
                  required
                  value={form.endDate}
                  onChange={(next) =>
                    setForm((prev) => ({ ...prev, endDate: next }))
                  }
                />
              </div>

              {!form.allDay ? (
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="event-end-time"
                    className="text-[13px] font-medium text-[var(--nos-ink-secondary)]"
                  >
                    Hora de término
                  </label>
                  <input
                    id="event-end-time"
                    type="time"
                    required
                    value={form.endTime}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, endTime: e.target.value }))
                    }
                    className="nos-input tabular-nums-nos"
                  />
                </div>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="event-location"
                className="text-[13px] font-medium text-[var(--nos-ink-secondary)]"
              >
                Local (opcional)
              </label>
              <input
                id="event-location"
                type="text"
                maxLength={200}
                value={form.location}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, location: e.target.value }))
                }
                placeholder="Ex: Shopping Iguatemi"
                className="nos-input"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="event-description"
                className="text-[13px] font-medium text-[var(--nos-ink-secondary)]"
              >
                Descrição (opcional)
              </label>
              <textarea
                id="event-description"
                rows={3}
                maxLength={2000}
                value={form.description}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, description: e.target.value }))
                }
                placeholder="Detalhes, reserva ou observações."
                className="nos-input min-h-[88px] resize-y"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={savingEvent}
                className="nos-btn-primary"
              >
                {savingEvent
                  ? 'Salvando...'
                  : editingEvent
                    ? 'Salvar alterações'
                    : 'Salvar evento'}
              </button>
              <button
                type="button"
                disabled={savingEvent}
                onClick={closeComposer}
                className="nos-btn-secondary"
              >
                Cancelar
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {activeMonthData ? (
        <section
          aria-label="Detalhes do dia selecionado"
          className="nos-card flex flex-col gap-4 p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1.5">
              <h2 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
                {formatLongDatePtBr(selectedDate)}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                {selectedDay ? (
                  <span
                    className={`inline-flex w-fit items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ${getDayBadgeClass(selectedDay.kind)}`}
                  >
                    {DAY_KIND_LABEL[selectedDay.kind]}
                  </span>
                ) : null}
                {(selectedDay?.holidays ?? []).map((holiday) => (
                  <span
                    key={`${holiday.source}:${holiday.name}`}
                    className="inline-flex w-fit items-center gap-1 rounded-full border border-[rgba(56,189,248,0.40)] bg-[var(--nos-blue-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--nos-blue-text)]"
                  >
                    <Sparkles size={11} strokeWidth={2} aria-hidden="true" />
                    <span>Feriado · {holiday.name}</span>
                  </span>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={openNewEventComposer}
              className="nos-btn-primary"
            >
              <Plus size={16} strokeWidth={2} aria-hidden="true" />
              <span>Novo evento</span>
            </button>
          </div>

          {selectedDay && (selectedDay.counters?.length ?? 0) > 0 ? (
            <div className="flex flex-col gap-2 rounded-[14px] border border-[rgba(255,77,148,0.28)] bg-[var(--nos-pink-soft)] p-3.5">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--nos-pink-text)]">
                <Heart size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>Datas dos contadores</span>
              </div>
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {selectedDay.counters.map((counter) => (
                  <li
                    key={counter.id}
                    className="flex items-start gap-2.5 rounded-[10px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3 py-2"
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${COUNTER_DOT_CLASS[counter.accentColor]}`}
                    />
                    <div className="min-w-0">
                      <p className="m-0 text-[14px] font-semibold text-[var(--nos-ink-primary)]">
                        {counter.title}
                      </p>
                      <p className="tabular-nums-nos m-0 mt-0.5 text-[12px] text-[var(--nos-ink-secondary)]">
                        {describeCounterMarker(counter)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex flex-col gap-2 rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-3.5">
            <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--nos-ink-secondary)]">
              <Clock size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>Janelas livres em comum</span>
            </div>
            {selectedDay && selectedDay.freeWindows.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {selectedDay.freeWindows.map((windowItem) => (
                  <span
                    key={`${windowItem.start}-${windowItem.end}`}
                    className="tabular-nums-nos inline-flex items-center rounded-full border border-[rgba(52,211,153,0.34)] bg-[var(--nos-green-soft)] px-3 py-1 text-[13px] font-medium text-[var(--nos-green-text)]"
                  >
                    {windowItem.start}–{windowItem.end}
                  </span>
                ))}
              </div>
            ) : (
              <p className="m-0 text-[13px] text-[var(--nos-ink-secondary)]">
                Sem janelas livres neste dia.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="text-[13px] text-[var(--nos-ink-secondary)]">
              {selectedDay && selectedDay.manualBusyBy.length > 0 ? (
                <span>
                  Bloqueio manual:{' '}
                  {selectedDay.manualBusyBy
                    .map((u) => (u === 'thiago' ? 'Thiago' : 'Nathaly'))
                    .join(', ')}
                </span>
              ) : (
                <span>Sem bloqueio manual neste dia.</span>
              )}
            </div>
            <button
              type="button"
              disabled={manualBusyPending}
              onClick={() => void handleToggleManualBusy(isManualBusyByMe)}
              className="nos-btn-secondary px-3.5 text-[13px]"
            >
              {manualBusyPending
                ? 'Atualizando...'
                : isManualBusyByMe
                  ? 'Remover bloqueio manual'
                  : 'Marcar dia como ocupado'}
            </button>
          </div>

          <div className="flex flex-col gap-2.5 border-t border-[var(--nos-border-subtle)] pt-4">
            <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--nos-ink-primary)]">
              <CalendarDays
                size={16}
                strokeWidth={1.75}
                aria-hidden="true"
                className="text-[var(--nos-pink-text)]"
              />
              <span>Eventos do casal</span>
            </div>

            {selectedDay && selectedDay.events.length > 0 ? (
              <ul className="m-0 flex list-none flex-col gap-3 p-0">
                {selectedDay.events.map((ev) => {
                  const isConfirmingDelete = confirmDeleteId === ev.id;
                  const isDeleting = deletingId === ev.id;
                  return (
                    <li
                      key={ev.id}
                      className="flex flex-col gap-2.5 rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="m-0 text-[15px] font-semibold text-[var(--nos-ink-primary)]">
                            {ev.title}
                          </p>
                          <p className="tabular-nums-nos m-0 mt-1 text-[13px] text-[var(--nos-pink-text)]">
                            {formatEventTimeRange(ev, activeTimezone)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditEventComposer(ev)}
                            aria-label={`Editar ${ev.title}`}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-primary)] hover:border-[rgba(255,255,255,0.22)]"
                          >
                            <Pencil size={15} strokeWidth={1.75} aria-hidden="true" />
                          </button>
                          {!isConfirmingDelete ? (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(ev.id)}
                              aria-label={`Excluir ${ev.title}`}
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-primary)] hover:border-[rgba(255,255,255,0.22)]"
                            >
                              <Trash2 size={15} strokeWidth={1.75} aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {ev.location ? (
                        <p className="m-0 inline-flex items-center gap-1.5 text-[13px] text-[var(--nos-ink-secondary)]">
                          <MapPin size={14} strokeWidth={1.75} aria-hidden="true" />
                          <span>{ev.location}</span>
                        </p>
                      ) : null}

                      {ev.description ? (
                        <p className="m-0 text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
                          {ev.description}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap gap-1.5">
                        <span
                          className={
                            ev.googleSyncedThiago
                              ? 'inline-flex items-center rounded-full bg-[var(--nos-green-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--nos-green-text)]'
                              : 'inline-flex items-center rounded-full border border-[var(--nos-border-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--nos-ink-secondary)]'
                          }
                        >
                          Google Thiago:{' '}
                          {ev.googleSyncedThiago ? 'sincronizado' : 'pendente'}
                        </span>
                        <span
                          className={
                            ev.googleSyncedNathaly
                              ? 'inline-flex items-center rounded-full bg-[var(--nos-green-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--nos-green-text)]'
                              : 'inline-flex items-center rounded-full border border-[var(--nos-border-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--nos-ink-secondary)]'
                          }
                        >
                          Google Nathaly:{' '}
                          {ev.googleSyncedNathaly ? 'sincronizado' : 'pendente'}
                        </span>
                      </div>

                      {isConfirmingDelete ? (
                        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--nos-border-subtle)] pt-2.5">
                          <span className="text-[13px] text-[var(--nos-ink-secondary)]">
                            Excluir este evento?
                          </span>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDeleteEvent(ev.id)}
                            className="nos-btn-secondary border-[rgba(250,250,252,0.32)] px-3 text-[13px]"
                          >
                            {isDeleting ? 'Excluindo...' : 'Confirmar'}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="inline-flex min-h-[44px] items-center rounded-[12px] px-2.5 text-[13px] font-medium text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="m-0 text-[13px] text-[var(--nos-ink-secondary)]">
                Nenhum evento marcado neste dia.
              </p>
            )}
          </div>

          {(selectedDay?.googleEvents?.length ?? 0) > 0 ||
          googleStatus?.partners.some((p) => p.connected) ? (
            <div className="flex flex-col gap-2.5 border-t border-[var(--nos-border-subtle)] pt-4">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--nos-ink-primary)]">
                <Clock
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="text-[var(--nos-blue-text)]"
                />
                <span>Compromissos do Google Agenda</span>
              </div>

              {selectedDay && (selectedDay.googleEvents?.length ?? 0) > 0 ? (
                <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                  {selectedDay.googleEvents.map((ev) => (
                    <li
                      key={ev.id}
                      className="flex flex-col gap-1.5 rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          {ev.hiddenTitle ? (
                            <Lock
                              size={14}
                              strokeWidth={1.75}
                              aria-hidden="true"
                              className="shrink-0 text-[var(--nos-ink-secondary)]"
                            />
                          ) : null}
                          <p className="m-0 truncate text-[14px] font-semibold text-[var(--nos-ink-primary)]">
                            {ev.title}
                          </p>
                        </div>
                        <span className="inline-flex shrink-0 items-center rounded-full border border-[rgba(56,189,248,0.34)] bg-[var(--nos-blue-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--nos-blue-text)]">
                          {ev.ownerUsername === 'thiago' ? 'Thiago' : 'Nathaly'}
                        </span>
                      </div>

                      <p className="tabular-nums-nos m-0 text-[12px] text-[var(--nos-ink-secondary)]">
                        {formatEventTimeRange(ev, activeTimezone)}
                      </p>

                      {ev.location ? (
                        <p className="m-0 inline-flex items-center gap-1.5 text-[12px] text-[var(--nos-ink-secondary)]">
                          <MapPin
                            size={13}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>{ev.location}</span>
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-[13px] text-[var(--nos-ink-secondary)]">
                  Nenhum compromisso individual do Google Agenda neste dia.
                </p>
              )}
            </div>
          ) : null}
        </section>
      ) : null}

      <GoogleCalendarSettingsCard
        status={googleStatus}
        loading={googleLoading}
        error={googleError}
        onRetry={() => void loadGoogleStatus()}
        onStatusChange={(next) => setGoogleStatus(next)}
        onMonthRefresh={(refresh) =>
          void loadMonth(monthRef.current, Boolean(refresh))
        }
        redirectToUrl={redirectToUrl}
      />
    </div>
  );
}
