import type {
  SacCategory,
  SacCategorySummary,
  SacMessageDto,
  SacSeverity,
  SacStatus,
  SacTicketDetailDto,
  SacTicketDto,
  SacTriageDraft,
  SacTriageResponseDto,
  SacTriageTurn,
} from '@nos/shared';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  FileText,
  RotateCcw,
  Scale,
  Send,
  ShieldAlert,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  SAC_CATEGORY_LABELS,
  SAC_SEVERITY_LABELS,
  SAC_STATUS_LABELS,
  SacTicketDetailPanel,
  formatDateTimePtBr,
  getSacSeverityBadgeClass,
  getSacStatusBadgeClass,
} from '../components/SacTicketDetailPanel';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';

type SacTabKey = 'abrir' | 'protocolos' | 'melhorias';
type StatusFilter = 'all' | SacStatus;

const SAC_TABS: readonly { key: SacTabKey; label: string }[] = [
  { key: 'abrir', label: 'Abrir Reclamação' },
  { key: 'protocolos', label: 'Meus Protocolos' },
  { key: 'melhorias', label: 'Pontos de Melhoria' },
];

const SAC_CATEGORIES = Object.keys(SAC_CATEGORY_LABELS) as SacCategory[];
const SAC_SEVERITIES = Object.keys(SAC_SEVERITY_LABELS) as SacSeverity[];
const SAC_STATUSES = Object.keys(SAC_STATUS_LABELS) as SacStatus[];

const SAC_MISSING_FIELD_LABELS: Record<string, string> = {
  category: 'categoria',
  severity: 'gravidade',
  summary: 'resumo',
  details: 'detalhes do ocorrido',
  expectedResolution: 'resolução esperada',
  incidentDate: 'data do ocorrido',
};

interface DraftFormState {
  category: SacCategory;
  severity: SacSeverity;
  summary: string;
  details: string;
  expectedResolution: string;
  incidentDate: string;
}

function emptyDraftForm(): DraftFormState {
  return {
    category: 'comunicacao',
    severity: 'leve',
    summary: '',
    details: '',
    expectedResolution: '',
    incidentDate: '',
  };
}

function draftToFormState(draft: SacTriageDraft): DraftFormState {
  return {
    category: draft.category,
    severity: draft.severity,
    summary: draft.summary,
    details: draft.details,
    expectedResolution: draft.expectedResolution,
    incidentDate: draft.incidentDate ?? '',
  };
}

function resolveTabParam(raw: string | null): SacTabKey {
  if (raw === 'protocolos' || raw === 'melhorias' || raw === 'abrir') {
    return raw;
  }
  return 'abrir';
}

function formatOpenLabel(count: number): string {
  return count === 1 ? '1 aberta' : `${count} abertas`;
}

function formatResolvedLabel(count: number): string {
  return count === 1 ? '1 resolvida' : `${count} resolvidas`;
}

export function SacPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = resolveTabParam(searchParams.get('tab'));

  const tabRefs = useRef<Partial<Record<SacTabKey, HTMLButtonElement | null>>>(
    {},
  );
  const triageInputRef = useRef<HTMLTextAreaElement | null>(null);
  const mountedRef = useRef(true);
  const listSeqRef = useRef(0);
  const detailSeqRef = useRef(0);
  const triageSeqRef = useRef(0);
  const selectedTicketIdRef = useRef<string | null>(null);
  const activeTabRef = useRef<SacTabKey>(activeTab);
  const statusFilterRef = useRef<StatusFilter>('all');

  activeTabRef.current = activeTab;

  // Triage & formal confirmation card state
  const [turns, setTurns] = useState<SacTriageTurn[]>([]);
  const [triageInput, setTriageInput] = useState('');
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageError, setTriageError] = useState<string | null>(null);
  const [missingFields, setMissingFields] = useState<string[]>([]);
  const [draftSource, setDraftSource] = useState<null | 'ai' | 'manual'>(null);
  const [draftForm, setDraftForm] = useState<DraftFormState>(emptyDraftForm);
  const [submitTicketError, setSubmitTicketError] = useState<string | null>(
    null,
  );
  const [submittingTicket, setSubmittingTicket] = useState(false);

  // Ticket lists & improvement summary state
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [tickets, setTickets] = useState<SacTicketDto[]>([]);
  const [improvementSummary, setImprovementSummary] = useState<
    SacCategorySummary[]
  >([]);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  // Selected ticket detail state
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] =
    useState<SacTicketDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  statusFilterRef.current = statusFilter;
  selectedTicketIdRef.current = selectedTicketId;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      listSeqRef.current += 1;
      detailSeqRef.current += 1;
      triageSeqRef.current += 1;
    };
  }, []);

  const loadTickets = useCallback(
    async (
      tab: Exclude<SacTabKey, 'abrir'>,
      status: StatusFilter,
      options: { silent?: boolean } = {},
    ) => {
      const seq = ++listSeqRef.current;
      const view = tab === 'protocolos' ? 'mine_opened' : 'my_improvements';
      if (!options.silent) {
        setListError(null);
        setListLoading(true);
        setTickets([]);
        setImprovementSummary([]);
      }

      try {
        const params = new URLSearchParams({ view });
        if (status !== 'all') {
          params.set('status', status);
        }
        const data = await apiFetch<{
          tickets: SacTicketDto[];
          improvementSummary: SacCategorySummary[];
        }>(`/api/sac/tickets?${params.toString()}`);

        if (
          !mountedRef.current ||
          seq !== listSeqRef.current ||
          activeTabRef.current !== tab
        ) {
          return;
        }
        setListError(null);
        setTickets(data.tickets);
        setImprovementSummary(data.improvementSummary);
      } catch (err) {
        if (!mountedRef.current || seq !== listSeqRef.current) return;
        if (!options.silent) {
          setTickets([]);
          setImprovementSummary([]);
          setListError(
            err instanceof ApiError
              ? err.message
              : 'Não foi possível carregar os protocolos agora.',
          );
        }
      } finally {
        if (mountedRef.current && seq === listSeqRef.current && !options.silent) {
          setListLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (activeTab === 'abrir') {
      listSeqRef.current += 1;
      setListLoading(false);
      return;
    }
    void loadTickets(activeTab, statusFilter);
  }, [activeTab, statusFilter, loadTickets]);

  function resetDetailSelection() {
    detailSeqRef.current += 1;
    selectedTicketIdRef.current = null;
    setSelectedTicketId(null);
    setSelectedDetail(null);
    setDetailError(null);
    setDetailLoading(false);
  }

  function selectTab(nextTab: SacTabKey, focusButton = false) {
    activeTabRef.current = nextTab;
    resetDetailSelection();
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', nextTab);
        return next;
      },
      { replace: true },
    );
    if (focusButton) {
      tabRefs.current[nextTab]?.focus();
    }
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let targetIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      targetIndex = (index + 1) % SAC_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      targetIndex = (index - 1 + SAC_TABS.length) % SAC_TABS.length;
    } else if (event.key === 'Home') {
      targetIndex = 0;
    } else if (event.key === 'End') {
      targetIndex = SAC_TABS.length - 1;
    }

    if (targetIndex === null) return;
    event.preventDefault();
    const targetTab = SAC_TABS[targetIndex];
    if (targetTab) {
      selectTab(targetTab.key, true);
    }
  }

  const openTicketDetail = useCallback(async (ticketId: string) => {
    const seq = ++detailSeqRef.current;
    selectedTicketIdRef.current = ticketId;
    setSelectedTicketId(ticketId);
    setSelectedDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const detail = await apiFetch<SacTicketDetailDto>(
        `/api/sac/tickets/${ticketId}`,
      );
      if (
        !mountedRef.current ||
        seq !== detailSeqRef.current ||
        selectedTicketIdRef.current !== ticketId
      ) {
        return;
      }
      setSelectedDetail(detail);
    } catch (err) {
      if (
        !mountedRef.current ||
        seq !== detailSeqRef.current ||
        selectedTicketIdRef.current !== ticketId
      ) {
        return;
      }
      setSelectedDetail(null);
      setDetailError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar os detalhes do protocolo.',
      );
    } finally {
      if (mountedRef.current && seq === detailSeqRef.current) {
        setDetailLoading(false);
      }
    }
  }, []);

  async function handleTriageSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = triageInput.trim();
    if (!trimmed) {
      setTriageError('Descreva o ocorrido antes de enviar para a triagem.');
      return;
    }

    const seq = ++triageSeqRef.current;
    const priorTurns = turns;
    const priorDraftSource = draftSource;
    const userTurn: SacTriageTurn = { role: 'user', content: trimmed };
    const sliced = [...priorTurns, userTurn].slice(-24);
    while (sliced.length > 0 && sliced[0]?.role === 'assistant') {
      sliced.shift();
    }

    setTriageError(null);
    setSubmitTicketError(null);
    setTriageLoading(true);
    setTriageInput('');
    setTurns(sliced);

    try {
      const res = await apiFetch<SacTriageResponseDto>('/api/sac/triage', {
        method: 'POST',
        body: JSON.stringify({ turns: sliced }),
      });
      if (!mountedRef.current || seq !== triageSeqRef.current) return;
      setTurns([...sliced, { role: 'assistant', content: res.reply }]);
      setMissingFields(res.missingFields);
      if (res.readyToConfirm && res.draft) {
        setDraftForm(draftToFormState(res.draft));
        setDraftSource('ai');
      } else if (priorDraftSource === 'ai') {
        setDraftSource(null);
        setDraftForm(emptyDraftForm());
      }
    } catch (err) {
      if (!mountedRef.current || seq !== triageSeqRef.current) return;
      // Roll back the failed user turn and restore input so retry stays clean.
      setTurns(priorTurns);
      setTriageInput(trimmed);
      setTriageError(
        err instanceof ApiError
          ? `${err.message.replace(/\.+$/, '')}. Você pode preencher o formulário formal manualmente.`
          : 'A triagem por IA está indisponível no momento. Você pode preencher o formulário formal manualmente.',
      );
    } finally {
      if (mountedRef.current && seq === triageSeqRef.current) {
        setTriageLoading(false);
      }
    }
  }

  function handleOpenManualForm() {
    setSubmitTicketError(null);
    if (draftSource === null) {
      setDraftForm((prev) => ({
        ...emptyDraftForm(),
        details: prev.details || triageInput.trim(),
      }));
    }
    setDraftSource('manual');
  }

  function handleResetTriage() {
    triageSeqRef.current += 1;
    setTriageLoading(false);
    setTurns([]);
    setTriageInput('');
    setTriageError(null);
    setMissingFields([]);
    setDraftSource(null);
    setDraftForm(emptyDraftForm());
    setSubmitTicketError(null);
    triageInputRef.current?.focus();
  }

  async function handleConfirmTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const summary = draftForm.summary.trim();
    const details = draftForm.details.trim();
    const expectedResolution = draftForm.expectedResolution.trim();
    const incidentDate = draftForm.incidentDate.trim();

    if (!summary || !details || !expectedResolution) {
      setSubmitTicketError(
        'Preencha resumo, detalhes do ocorrido e resolução esperada para protocolar.',
      );
      return;
    }
    if (incidentDate && !/^\d{4}-\d{2}-\d{2}$/.test(incidentDate)) {
      setSubmitTicketError(
        'Informe a data do ocorrido no formato AAAA-MM-DD ou deixe em branco.',
      );
      return;
    }

    setSubmitTicketError(null);
    setSubmittingTicket(true);
    try {
      const created = await apiFetch<SacTicketDetailDto>('/api/sac/tickets', {
        method: 'POST',
        body: JSON.stringify({
          category: draftForm.category,
          severity: draftForm.severity,
          summary,
          details,
          expectedResolution,
          incidentDate: incidentDate || null,
          rawTranscript: draftSource === 'manual' ? [] : turns.slice(-40),
        }),
      });
      if (!mountedRef.current) return;

      // Reset triage composer and invalidate any in-flight triage turn.
      triageSeqRef.current += 1;
      setTriageLoading(false);
      setTurns([]);
      setTriageInput('');
      setTriageError(null);
      setMissingFields([]);
      setDraftSource(null);
      setDraftForm(emptyDraftForm());

      // Navigate straight to the newly issued protocol detail.
      detailSeqRef.current += 1;
      selectedTicketIdRef.current = created.ticket.id;
      activeTabRef.current = 'protocolos';
      statusFilterRef.current = 'all';
      setSelectedTicketId(created.ticket.id);
      setSelectedDetail(created);
      setDetailError(null);
      setDetailLoading(false);
      setStatusFilter('all');
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('tab', 'protocolos');
          return next;
        },
        { replace: true },
      );
    } catch (err) {
      if (!mountedRef.current) return;
      setSubmitTicketError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível registrar o protocolo agora.',
      );
    } finally {
      if (mountedRef.current) {
        setSubmittingTicket(false);
      }
    }
  }

  function handleDetailChange(updated: SacTicketDetailDto) {
    if (selectedTicketIdRef.current === updated.ticket.id) {
      setSelectedDetail(updated);
    }
    setTickets((prev) =>
      prev.map((item) => (item.id === updated.ticket.id ? updated.ticket : item)),
    );
    const liveTab = activeTabRef.current;
    if (liveTab !== 'abrir') {
      void loadTickets(liveTab, statusFilterRef.current, { silent: true });
    }
  }

  function handleMessageSent(result: {
    message: SacMessageDto;
    ticket: SacTicketDto;
    previousStatus: SacStatus;
  }) {
    if (selectedTicketIdRef.current === result.ticket.id) {
      setSelectedDetail((prev) => {
        if (!prev || prev.ticket.id !== result.ticket.id) return prev;
        return {
          ...prev,
          ticket: result.ticket,
          messages: [...prev.messages, result.message],
        };
      });
    }
    setTickets((prev) =>
      prev.map((item) => (item.id === result.ticket.id ? result.ticket : item)),
    );

    if (
      result.ticket.status !== result.previousStatus &&
      selectedTicketIdRef.current === result.ticket.id
    ) {
      // Refresh detail quietly so server-generated status history row appears.
      const ticketId = result.ticket.id;
      const seq = ++detailSeqRef.current;
      void apiFetch<SacTicketDetailDto>(`/api/sac/tickets/${ticketId}`)
        .then((fresh) => {
          if (
            !mountedRef.current ||
            seq !== detailSeqRef.current ||
            selectedTicketIdRef.current !== ticketId
          ) {
            return;
          }
          setSelectedDetail(fresh);
        })
        .catch(() => {
          // Non-fatal: message and new ticket status are already rendered.
        });
    }

    const liveTab = activeTabRef.current;
    if (liveTab !== 'abrir') {
      void loadTickets(liveTab, statusFilterRef.current, { silent: true });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <p className="m-0 text-[12px] font-medium tracking-[0.04em] text-[var(--nos-pink-text)] uppercase">
            Ouvidoria do Casal
          </p>
          <h1 className="font-display m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
            SAC do Casal
          </h1>
          <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
            Atendimento formal com protocolo numerado, histórico auditável e
            pontos de melhoria.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Seções do SAC do Casal"
          className="inline-flex w-full flex-wrap overflow-x-auto rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] p-1 sm:w-fit sm:flex-nowrap"
        >
          {SAC_TABS.map((tab, index) => {
            const isSelected = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                ref={(el) => {
                  tabRefs.current[tab.key] = el;
                }}
                id={`sac-tab-${tab.key}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`sac-panel-${tab.key}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => selectTab(tab.key)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={[
                  'min-h-[44px] flex-1 whitespace-nowrap rounded-[10px] px-2.5 text-[14px] font-medium transition-colors motion-reduce:transition-none sm:flex-none sm:px-3.5',
                  isSelected
                    ? 'bg-[var(--nos-elevated)] text-[var(--nos-pink-text)]'
                    : 'text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
                ].join(' ')}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      <div
        id={`sac-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`sac-tab-${activeTab}`}
        tabIndex={0}
        className="rounded-[12px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nos-pink)]"
      >
        {activeTab === 'abrir' ? (
          <div className="flex flex-col gap-5">
            <section
              aria-label="Triagem formal da ouvidoria"
              className="nos-card flex flex-col gap-4 p-5"
            >
              <div className="flex items-start gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]">
                  <Scale size={20} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
                    Atendimento Inicial de Triagem
                  </h2>
                  <p className="m-0 mt-1 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
                    Prezado(a), relate os fatos com data aproximada e a solução
                    esperada. Nossa triagem gera o resumo formal para emissão do
                    protocolo <span className="tabular-nums-nos font-mono">SAC-AAAA-NNNN</span>.
                  </p>
                </div>
              </div>

              {turns.length > 0 ? (
                <ol className="m-0 flex list-none flex-col gap-3 border-t border-[var(--nos-border-subtle)] pt-4 p-0">
                  {turns.map((turn, idx) => {
                    const isUser = turn.role === 'user';
                    return (
                      <li
                        key={`${turn.role}-${idx}`}
                        className={[
                          'rounded-[14px] border p-3.5',
                          isUser
                            ? 'border-[rgba(255,133,184,0.24)] bg-[var(--nos-elevated)]'
                            : 'border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)]',
                        ].join(' ')}
                      >
                        <p className="m-0 text-[12px] font-medium text-[var(--nos-ink-secondary)]">
                          {isUser
                            ? user?.displayName ?? 'Você'
                            : 'Ouvidoria do Casal'}
                        </p>
                        <p className="m-0 mt-1.5 whitespace-pre-wrap text-[15px] leading-[1.5] text-[var(--nos-ink-primary)]">
                          {turn.content}
                        </p>
                      </li>
                    );
                  })}
                </ol>
              ) : null}

              {missingFields.length > 0 && draftSource === null ? (
                <p className="m-0 text-[13px] text-[var(--nos-blue-text)]">
                  Campos pendentes para finalizar o protocolo:{' '}
                  {missingFields
                    .map((field) => SAC_MISSING_FIELD_LABELS[field] ?? field)
                    .join(', ')}
                  .
                </p>
              ) : null}

              {triageError ? (
                <div
                  role="alert"
                  className="flex flex-col gap-3 rounded-[14px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-4 py-3.5 text-[14px] leading-[1.45] text-[var(--nos-ink-primary)]"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle
                      size={18}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
                    />
                    <span>{triageError}</span>
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={handleOpenManualForm}
                      className="nos-btn-secondary text-[14px]"
                    >
                      <Edit3 size={16} strokeWidth={1.75} aria-hidden="true" />
                      <span>Preencher formulário formal manualmente</span>
                    </button>
                  </div>
                </div>
              ) : null}

              <form
                onSubmit={(e) => void handleTriageSubmit(e)}
                className="flex flex-col gap-3 border-t border-[var(--nos-border-subtle)] pt-4"
              >
                <label
                  htmlFor="sac-triage-input"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Descreva o ocorrido
                </label>
                <textarea
                  ref={triageInputRef}
                  id="sac-triage-input"
                  rows={3}
                  maxLength={2000}
                  value={triageInput}
                  onChange={(e) => setTriageInput(e.target.value)}
                  placeholder="Ex: Combinamos de sair às 20h ontem e houve atraso sem aviso..."
                  className="nos-input min-h-[104px] resize-y"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleOpenManualForm}
                      className="nos-btn-secondary text-[13px]"
                    >
                      <Edit3 size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>Preencher manualmente</span>
                    </button>
                    {turns.length > 0 ? (
                      <button
                        type="button"
                        onClick={handleResetTriage}
                        className="nos-btn-secondary text-[13px]"
                      >
                        <RotateCcw
                          size={15}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>Reiniciar atendimento</span>
                      </button>
                    ) : null}
                  </div>

                  <button
                    type="submit"
                    disabled={triageLoading}
                    className="nos-btn-primary"
                  >
                    <Send size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>
                      {triageLoading ? 'Analisando...' : 'Enviar para triagem'}
                    </span>
                  </button>
                </div>
              </form>
            </section>

            {draftSource !== null ? (
              <section
                aria-label="Cartão de Confirmação Formal"
                className="nos-card nos-reveal-pop p-5"
              >
                <form
                  onSubmit={(e) => void handleConfirmTicket(e)}
                  className="flex flex-col gap-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileText
                        size={18}
                        strokeWidth={1.75}
                        aria-hidden="true"
                        className="text-[var(--nos-pink-text)]"
                      />
                      <h2 className="font-display m-0 text-[20px] font-semibold text-[var(--nos-ink-primary)]">
                        Cartão de Confirmação Formal
                      </h2>
                    </div>
                    <span className="rounded-full bg-[var(--nos-blue-soft)] px-2.5 py-1 text-[12px] font-medium text-[var(--nos-blue-text)]">
                      {draftSource === 'ai'
                        ? 'Gerado pela triagem IA'
                        : 'Preenchimento manual'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="sac-draft-category"
                        className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                      >
                        Categoria
                      </label>
                      <select
                        id="sac-draft-category"
                        value={draftForm.category}
                        onChange={(e) =>
                          setDraftForm((prev) => ({
                            ...prev,
                            category: e.target.value as SacCategory,
                          }))
                        }
                        className="nos-input"
                      >
                        {SAC_CATEGORIES.map((category) => (
                          <option key={category} value={category}>
                            {SAC_CATEGORY_LABELS[category]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="sac-draft-severity"
                        className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                      >
                        Gravidade
                      </label>
                      <select
                        id="sac-draft-severity"
                        value={draftForm.severity}
                        onChange={(e) =>
                          setDraftForm((prev) => ({
                            ...prev,
                            severity: e.target.value as SacSeverity,
                          }))
                        }
                        className="nos-input"
                      >
                        {SAC_SEVERITIES.map((severity) => (
                          <option key={severity} value={severity}>
                            {SAC_SEVERITY_LABELS[severity]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="sac-draft-incident-date"
                        className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                      >
                        Data do ocorrido
                      </label>
                      <input
                        id="sac-draft-incident-date"
                        type="date"
                        value={draftForm.incidentDate}
                        onChange={(e) =>
                          setDraftForm((prev) => ({
                            ...prev,
                            incidentDate: e.target.value,
                          }))
                        }
                        className="nos-input tabular-nums-nos"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="sac-draft-summary"
                      className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                    >
                      Resumo
                    </label>
                    <input
                      id="sac-draft-summary"
                      type="text"
                      maxLength={160}
                      value={draftForm.summary}
                      onChange={(e) =>
                        setDraftForm((prev) => ({
                          ...prev,
                          summary: e.target.value,
                        }))
                      }
                      placeholder="Título objetivo do ocorrido"
                      className="nos-input"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="sac-draft-details"
                      className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                    >
                      Detalhes do ocorrido
                    </label>
                    <textarea
                      id="sac-draft-details"
                      rows={3}
                      maxLength={4000}
                      value={draftForm.details}
                      onChange={(e) =>
                        setDraftForm((prev) => ({
                          ...prev,
                          details: e.target.value,
                        }))
                      }
                      placeholder="Relato factual para constar nos autos..."
                      className="nos-input min-h-[96px] resize-y"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="sac-draft-expected"
                      className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                    >
                      Resolução esperada
                    </label>
                    <textarea
                      id="sac-draft-expected"
                      rows={2}
                      maxLength={1000}
                      value={draftForm.expectedResolution}
                      onChange={(e) =>
                        setDraftForm((prev) => ({
                          ...prev,
                          expectedResolution: e.target.value,
                        }))
                      }
                      placeholder="Qual combinado ou ajuste resolve a situação?"
                      className="nos-input min-h-[76px] resize-y"
                    />
                  </div>

                  {submitTicketError ? (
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
                      <span>{submitTicketError}</span>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--nos-border-subtle)] pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        if (draftSource === 'manual') {
                          setDraftSource(null);
                        } else {
                          triageInputRef.current?.focus();
                        }
                      }}
                      className="nos-btn-secondary"
                    >
                      {draftSource === 'manual'
                        ? 'Fechar formulário'
                        : 'Continuar ajustando'}
                    </button>
                    <button
                      type="submit"
                      disabled={submittingTicket}
                      className="nos-btn-primary"
                    >
                      <CheckCircle2
                        size={16}
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      <span>
                        {submittingTicket
                          ? 'Protocolando...'
                          : 'Confirmar e Protocolar'}
                      </span>
                    </button>
                  </div>
                </form>
              </section>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {activeTab === 'melhorias' &&
            selectedTicketId === null &&
            !listError &&
            improvementSummary.length > 0 ? (
              <section
                aria-label="Resumo por categoria"
                className="flex flex-col gap-3"
              >
                <div className="flex items-center gap-2">
                  <ShieldAlert
                    size={18}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="text-[var(--nos-pink-text)]"
                  />
                  <h2 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
                    Temas recorrentes
                  </h2>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {improvementSummary.map((item) => (
                    <div
                      key={item.category}
                      className="nos-card flex flex-col gap-1.5 p-4"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[14px] font-semibold text-[var(--nos-ink-primary)]">
                          {SAC_CATEGORY_LABELS[item.category]}
                        </span>
                        <span className="font-display tabular-nums-nos text-[24px] font-bold leading-none text-[var(--nos-ink-primary)]">
                          {item.total}
                        </span>
                      </div>
                      <p className="tabular-nums-nos m-0 text-[12px] text-[var(--nos-ink-secondary)]">
                        <span className="text-[var(--nos-blue-text)]">
                          {formatOpenLabel(item.openCount)}
                        </span>{' '}
                        ·{' '}
                        <span className="text-[var(--nos-green-text)]">
                          {formatResolvedLabel(item.resolvedCount)}
                        </span>
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {selectedTicketId !== null ? (
              detailLoading ? (
                <div className="nos-card p-6 text-[14px] text-[var(--nos-ink-secondary)]">
                  Carregando protocolo...
                </div>
              ) : detailError ? (
                <div className="flex flex-col gap-3">
                  <div>
                    <button
                      type="button"
                      onClick={resetDetailSelection}
                      className="nos-btn-secondary px-3.5 text-[14px]"
                    >
                      Voltar para a lista
                    </button>
                  </div>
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
                      <span>{detailError}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void openTicketDetail(selectedTicketId)}
                      className="nos-btn-secondary px-3 text-[13px]"
                    >
                      Tentar novamente
                    </button>
                  </div>
                </div>
              ) : selectedDetail && user ? (
                <SacTicketDetailPanel
                  detail={selectedDetail}
                  currentUsername={user.username}
                  onBack={resetDetailSelection}
                  onDetailChange={handleDetailChange}
                  onMessageSent={handleMessageSent}
                />
              ) : null
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-[13px] text-[var(--nos-ink-secondary)]">
                    <span className="sr-only">Filtrar protocolos por status</span>
                    <select
                      aria-label="Filtrar protocolos por status"
                      value={statusFilter}
                      onChange={(e) =>
                        setStatusFilter(e.target.value as StatusFilter)
                      }
                      className="nos-input min-h-[44px] w-auto py-2"
                    >
                      <option value="all">Todos os status</option>
                      {SAC_STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {SAC_STATUS_LABELS[status]}
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    type="button"
                    onClick={() => void loadTickets(activeTab, statusFilter)}
                    className="nos-btn-secondary px-3.5 text-[13px]"
                  >
                    <RotateCcw size={15} strokeWidth={1.75} aria-hidden="true" />
                    <span>Atualizar protocolos</span>
                  </button>
                </div>

                {listError ? (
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
                      <span>{listError}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void loadTickets(activeTab, statusFilter)}
                      className="nos-btn-secondary px-3 text-[13px]"
                    >
                      Tentar novamente
                    </button>
                  </div>
                ) : null}

                {listLoading ? (
                  <div className="nos-card p-6 text-[14px] text-[var(--nos-ink-secondary)]">
                    Carregando protocolos...
                  </div>
                ) : listError ? null : tickets.length === 0 ? (
                  <div className="nos-card flex flex-col items-start gap-3 p-6">
                    <p className="m-0 text-[15px] font-medium text-[var(--nos-ink-primary)]">
                      {activeTab === 'protocolos'
                        ? 'Nenhum protocolo encontrado por aqui.'
                        : 'Nenhum ponto de melhoria registrado neste filtro.'}
                    </p>
                    <p className="m-0 text-[14px] text-[var(--nos-ink-secondary)]">
                      {activeTab === 'protocolos'
                        ? 'Quando você abrir uma reclamação, ela aparecerá aqui com número de protocolo e histórico.'
                        : 'Tudo em paz na ouvidoria por enquanto.'}
                    </p>
                    {activeTab === 'protocolos' ? (
                      <button
                        type="button"
                        onClick={() => selectTab('abrir')}
                        className="nos-btn-primary text-[14px]"
                      >
                        <Scale size={16} strokeWidth={1.75} aria-hidden="true" />
                        <span>Abrir Reclamação</span>
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <ul className="m-0 flex list-none flex-col gap-3 p-0">
                    {tickets.map((ticket) => (
                      <li key={ticket.id}>
                        <button
                          type="button"
                          onClick={() => void openTicketDetail(ticket.id)}
                          className="nos-card flex min-h-[44px] w-full cursor-pointer flex-col gap-2.5 p-4 text-left transition-colors hover:bg-[var(--nos-elevated)]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="tabular-nums-nos rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-2.5 py-0.5 font-mono text-[12px] font-semibold text-[var(--nos-ink-primary)]">
                                {ticket.protocolCode}
                              </span>
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[12px] font-medium ${getSacStatusBadgeClass(ticket.status)}`}
                              >
                                {SAC_STATUS_LABELS[ticket.status]}
                              </span>
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${getSacSeverityBadgeClass(ticket.severity)}`}
                              >
                                {SAC_SEVERITY_LABELS[ticket.severity]}
                              </span>
                            </div>
                            <time className="tabular-nums-nos text-[12px] text-[var(--nos-ink-secondary)]">
                              {formatDateTimePtBr(ticket.updatedAt)}
                            </time>
                          </div>

                          <p className="m-0 text-[16px] font-semibold leading-[1.35] text-[var(--nos-ink-primary)]">
                            {ticket.summary}
                          </p>

                          <p className="m-0 text-[13px] text-[var(--nos-ink-secondary)]">
                            {SAC_CATEGORY_LABELS[ticket.category]} ·{' '}
                            {activeTab === 'protocolos'
                              ? `Para ${ticket.respondentDisplayName}`
                              : `Aberta por ${ticket.complainantDisplayName}`}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
