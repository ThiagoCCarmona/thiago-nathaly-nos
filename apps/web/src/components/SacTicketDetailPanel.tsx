import {
  canComplainantTransitionSacStatus,
  type CoupleUsername,
  type SacCategory,
  type SacComplainantTargetStatus,
  type SacMessageDto,
  type SacReplyTone,
  type SacSeverity,
  type SacStatus,
  type SacTicketDetailDto,
  type SacTicketDto,
} from '@nos/shared';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  History,
  MessageSquare,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, apiFetch } from '../lib/api';

export const SAC_CATEGORY_LABELS: Record<SacCategory, string> = {
  atencao_carinho: 'Atenção e carinho',
  comunicacao: 'Comunicação',
  pontualidade: 'Pontualidade',
  ciumes: 'Ciúmes',
  combinados: 'Combinados',
  outro: 'Outro',
};

export const SAC_SEVERITY_LABELS: Record<SacSeverity, string> = {
  leve: 'Leve',
  moderado: 'Moderado',
  grave: 'Grave',
  critico: 'Crítico',
};

export const SAC_STATUS_LABELS: Record<SacStatus, string> = {
  ABERTA: 'Aberta',
  RESPONDIDA: 'Respondida',
  RESOLVIDA: 'Resolvida',
  AINDA_PRECISA_MELHORAR: 'Ainda precisa melhorar',
  CANCELADA: 'Cancelada',
};

export const SAC_REPLY_TONE_LABELS: Record<SacReplyTone, string> = {
  formal_meme: 'Formal pelo meme',
  carinhosa: 'Carinhosa e sincera',
  desculpas_pratico: 'Pedido de desculpas + plano prático',
};

const SAC_REPLY_TONES: readonly SacReplyTone[] = [
  'formal_meme',
  'carinhosa',
  'desculpas_pratico',
];

const TERMINAL_STATUSES = new Set<SacStatus>(['RESOLVIDA', 'CANCELADA']);

export function isSacTicketTerminal(status: SacStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

export function getSacStatusBadgeClass(status: SacStatus): string {
  switch (status) {
    case 'ABERTA':
      return 'bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]';
    case 'RESPONDIDA':
      return 'bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]';
    case 'AINDA_PRECISA_MELHORAR':
      return 'border border-[rgba(255,133,184,0.38)] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]';
    case 'RESOLVIDA':
      return 'bg-[var(--nos-green-soft)] text-[var(--nos-green-text)]';
    case 'CANCELADA':
      return 'border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-secondary)]';
  }
}

export function getSacSeverityBadgeClass(severity: SacSeverity): string {
  switch (severity) {
    case 'leve':
      return 'border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-secondary)]';
    case 'moderado':
      return 'bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]';
    case 'grave':
      return 'bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]';
    case 'critico':
      return 'border border-[rgba(250,250,252,0.32)] bg-[var(--nos-elevated)] text-[var(--nos-ink-primary)]';
  }
}

export function formatIsoDatePtBr(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDateTimePtBr(isoDateTime: string): string {
  const parsed = new Date(isoDateTime);
  if (Number.isNaN(parsed.getTime())) return isoDateTime;
  return parsed.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export interface SacTicketDetailPanelProps {
  detail: SacTicketDetailDto;
  currentUsername: CoupleUsername;
  onBack: () => void;
  onDetailChange: (detail: SacTicketDetailDto) => void;
  onMessageSent: (result: {
    message: SacMessageDto;
    ticket: SacTicketDto;
    previousStatus: SacStatus;
  }) => void;
}

export function SacTicketDetailPanel({
  detail,
  currentUsername,
  onBack,
  onDetailChange,
  onMessageSent,
}: SacTicketDetailPanelProps) {
  const { ticket, messages, history } = detail;
  const isComplainant = ticket.complainantUsername === currentUsername;
  const isRespondent = ticket.respondentUsername === currentUsername;
  const isTerminal = isSacTicketTerminal(ticket.status);

  const [replyBody, setReplyBody] = useState('');
  const [aiAssisted, setAiAssisted] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);

  const [selectedTone, setSelectedTone] = useState<SacReplyTone>('formal_meme');
  const [aiDrafts, setAiDrafts] = useState<string[]>([]);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<
    null | 'AINDA_PRECISA_MELHORAR' | 'CANCELADA'
  >(null);
  const [statusNote, setStatusNote] = useState('');

  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mountedRef = useRef(true);
  const ticketIdRef = useRef(ticket.id);
  const messageSeqRef = useRef(0);
  const aiSeqRef = useRef(0);
  const statusSeqRef = useRef(0);

  ticketIdRef.current = ticket.id;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      messageSeqRef.current += 1;
      aiSeqRef.current += 1;
      statusSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    ticketIdRef.current = ticket.id;
    messageSeqRef.current += 1;
    aiSeqRef.current += 1;
    statusSeqRef.current += 1;
    setReplyBody('');
    setAiAssisted(false);
    setSendingMessage(false);
    setMessageError(null);
    setAiDrafts([]);
    setGeneratingAi(false);
    setAiError(null);
    setStatusBusy(false);
    setStatusError(null);
    setPendingAction(null);
    setStatusNote('');
  }, [ticket.id]);

  function isCurrentRequest(
    capturedTicketId: string,
    seq: number,
    seqRef: { current: number },
  ): boolean {
    return (
      mountedRef.current &&
      ticketIdRef.current === capturedTicketId &&
      seqRef.current === seq
    );
  }

  const canResolve =
    isComplainant && canComplainantTransitionSacStatus(ticket.status, 'RESOLVIDA');
  const canNeedImprovement =
    isComplainant &&
    canComplainantTransitionSacStatus(ticket.status, 'AINDA_PRECISA_MELHORAR');
  const canCancel =
    isComplainant && canComplainantTransitionSacStatus(ticket.status, 'CANCELADA');

  async function handleSendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = replyBody.trim();
    if (!trimmed) {
      setMessageError('Escreva uma mensagem antes de enviar.');
      return;
    }

    const capturedTicketId = ticket.id;
    const seq = ++messageSeqRef.current;
    setMessageError(null);
    setSendingMessage(true);
    const previousStatus = ticket.status;
    try {
      const result = await apiFetch<{
        message: SacMessageDto;
        ticket: SacTicketDto;
      }>(`/api/sac/tickets/${capturedTicketId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          body: trimmed,
          aiAssisted,
        }),
      });
      if (!isCurrentRequest(capturedTicketId, seq, messageSeqRef)) return;
      setReplyBody('');
      setAiAssisted(false);
      onMessageSent({
        message: result.message,
        ticket: result.ticket,
        previousStatus,
      });
    } catch (err) {
      if (!isCurrentRequest(capturedTicketId, seq, messageSeqRef)) return;
      setMessageError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível enviar a mensagem agora.',
      );
    } finally {
      if (isCurrentRequest(capturedTicketId, seq, messageSeqRef)) {
        setSendingMessage(false);
      }
    }
  }

  async function handleGenerateAiReply() {
    const capturedTicketId = ticket.id;
    const seq = ++aiSeqRef.current;
    setAiError(null);
    setGeneratingAi(true);
    try {
      const result = await apiFetch<{ drafts: string[] }>(
        `/api/sac/tickets/${capturedTicketId}/ai-reply`,
        {
          method: 'POST',
          body: JSON.stringify({ tone: selectedTone }),
        },
      );
      if (!isCurrentRequest(capturedTicketId, seq, aiSeqRef)) return;
      setAiDrafts(result.drafts);
    } catch (err) {
      if (!isCurrentRequest(capturedTicketId, seq, aiSeqRef)) return;
      setAiDrafts([]);
      setAiError(
        err instanceof ApiError
          ? err.message
          : 'A resposta assistida por IA está indisponível no momento. Você pode responder manualmente abaixo.',
      );
    } finally {
      if (isCurrentRequest(capturedTicketId, seq, aiSeqRef)) {
        setGeneratingAi(false);
      }
    }
  }

  function handleSelectDraft(draft: string) {
    setReplyBody(draft);
    setAiAssisted(true);
    setMessageError(null);
    replyTextareaRef.current?.focus();
  }

  async function handleStatusTransition(
    toStatus: SacComplainantTargetStatus,
    note?: string,
  ) {
    const capturedTicketId = ticket.id;
    const seq = ++statusSeqRef.current;
    setStatusError(null);
    setStatusBusy(true);
    try {
      const payload: { toStatus: SacComplainantTargetStatus; note?: string | null } = {
        toStatus,
      };
      if (note !== undefined) {
        const trimmed = note.trim();
        payload.note = trimmed.length > 0 ? trimmed : null;
      }
      const updated = await apiFetch<SacTicketDetailDto>(
        `/api/sac/tickets/${capturedTicketId}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        },
      );
      if (!isCurrentRequest(capturedTicketId, seq, statusSeqRef)) return;
      setPendingAction(null);
      setStatusNote('');
      onDetailChange(updated);
    } catch (err) {
      if (!isCurrentRequest(capturedTicketId, seq, statusSeqRef)) return;
      setStatusError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar o status do protocolo.',
      );
    } finally {
      if (isCurrentRequest(capturedTicketId, seq, statusSeqRef)) {
        setStatusBusy(false);
      }
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <button
          type="button"
          onClick={onBack}
          className="nos-btn-secondary px-3.5 text-[14px]"
        >
          <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>Voltar para a lista</span>
        </button>
      </div>

      <article className="nos-card flex flex-col gap-4 p-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="tabular-nums-nos rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3 py-1 font-mono text-[13px] font-semibold text-[var(--nos-ink-primary)]">
                {ticket.protocolCode}
              </span>
              <span
                className={`rounded-full px-2.5 py-1 text-[12px] font-medium ${getSacStatusBadgeClass(ticket.status)}`}
              >
                {SAC_STATUS_LABELS[ticket.status]}
              </span>
              <span
                className={`rounded-full px-2.5 py-1 text-[12px] font-medium ${getSacSeverityBadgeClass(ticket.severity)}`}
              >
                {SAC_SEVERITY_LABELS[ticket.severity]}
              </span>
            </div>
            <h2 className="font-display m-0 text-[22px] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--nos-ink-primary)]">
              {ticket.summary}
            </h2>
          </div>
        </header>

        <dl className="m-0 grid grid-cols-1 gap-3 border-t border-[var(--nos-border-subtle)] pt-4 sm:grid-cols-2">
          <div>
            <dt className="text-[12px] font-medium text-[var(--nos-ink-secondary)]">
              Categoria
            </dt>
            <dd className="m-0 mt-0.5 text-[14px] text-[var(--nos-ink-primary)]">
              {SAC_CATEGORY_LABELS[ticket.category]}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] font-medium text-[var(--nos-ink-secondary)]">
              Data do ocorrido
            </dt>
            <dd className="tabular-nums-nos m-0 mt-0.5 text-[14px] text-[var(--nos-ink-primary)]">
              {ticket.incidentDate
                ? formatIsoDatePtBr(ticket.incidentDate)
                : 'Não informada'}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] font-medium text-[var(--nos-ink-secondary)]">
              Partes
            </dt>
            <dd className="m-0 mt-0.5 text-[14px] text-[var(--nos-ink-primary)]">
              {ticket.complainantDisplayName} → {ticket.respondentDisplayName}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] font-medium text-[var(--nos-ink-secondary)]">
              Abertura
            </dt>
            <dd className="tabular-nums-nos m-0 mt-0.5 text-[14px] text-[var(--nos-ink-primary)]">
              {formatDateTimePtBr(ticket.createdAt)}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[12px] font-medium text-[var(--nos-ink-secondary)]">
              Detalhes registrados
            </dt>
            <dd className="m-0 mt-1 whitespace-pre-wrap text-[15px] leading-[1.5] text-[var(--nos-ink-primary)]">
              {ticket.details}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[12px] font-medium text-[var(--nos-ink-secondary)]">
              Resolução esperada
            </dt>
            <dd className="m-0 mt-1 whitespace-pre-wrap text-[15px] leading-[1.5] text-[var(--nos-ink-primary)]">
              {ticket.expectedResolution}
            </dd>
          </div>
        </dl>

        {isComplainant && !isTerminal && (canResolve || canNeedImprovement || canCancel) ? (
          <section
            aria-label="Ações do protocolo"
            className="flex flex-col gap-3 border-t border-[var(--nos-border-subtle)] pt-4"
          >
            <p className="m-0 text-[13px] font-medium text-[var(--nos-ink-secondary)]">
              Atualizar situação do protocolo
            </p>

            <div className="flex flex-wrap gap-2">
              {canResolve ? (
                <button
                  type="button"
                  disabled={statusBusy}
                  onClick={() => void handleStatusTransition('RESOLVIDA')}
                  className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-[12px] border-0 bg-[var(--nos-green)] px-4 text-[14px] font-semibold text-[var(--nos-canvas)] transition-opacity hover:opacity-92 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <CheckCircle2 size={16} strokeWidth={2} aria-hidden="true" />
                  <span>Resolvida</span>
                </button>
              ) : null}

              {canNeedImprovement ? (
                <button
                  type="button"
                  disabled={statusBusy}
                  onClick={() => {
                    setStatusError(null);
                    setPendingAction((curr) =>
                      curr === 'AINDA_PRECISA_MELHORAR'
                        ? null
                        : 'AINDA_PRECISA_MELHORAR',
                    );
                  }}
                  className="nos-btn-secondary"
                >
                  <ShieldAlert size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>Ainda precisa melhorar</span>
                </button>
              ) : null}

              {canCancel ? (
                <button
                  type="button"
                  disabled={statusBusy}
                  onClick={() => {
                    setStatusError(null);
                    setPendingAction((curr) =>
                      curr === 'CANCELADA' ? null : 'CANCELADA',
                    );
                  }}
                  className="nos-btn-secondary"
                >
                  <Ban size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>Cancelar</span>
                </button>
              ) : null}
            </div>

            {pendingAction === 'AINDA_PRECISA_MELHORAR' ? (
              <div className="flex flex-col gap-3 rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-4">
                <label
                  htmlFor="sac-status-note"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Observação (opcional)
                </label>
                <textarea
                  id="sac-status-note"
                  rows={2}
                  maxLength={1000}
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                  placeholder="Explique o que ainda precisa ser ajustado..."
                  className="nos-input min-h-[76px] resize-y"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={statusBusy}
                    onClick={() =>
                      void handleStatusTransition(
                        'AINDA_PRECISA_MELHORAR',
                        statusNote,
                      )
                    }
                    className="nos-btn-primary text-[14px]"
                  >
                    {statusBusy ? 'Atualizando...' : 'Confirmar atualização'}
                  </button>
                  <button
                    type="button"
                    disabled={statusBusy}
                    onClick={() => {
                      setPendingAction(null);
                      setStatusNote('');
                    }}
                    className="nos-btn-secondary"
                  >
                    Voltar
                  </button>
                </div>
              </div>
            ) : null}

            {pendingAction === 'CANCELADA' ? (
              <div className="flex flex-col gap-3 rounded-[14px] border border-[rgba(250,250,252,0.22)] bg-[var(--nos-canvas)] p-4">
                <p className="m-0 text-[14px] leading-[1.45] text-[var(--nos-ink-primary)]">
                  Tem certeza que deseja cancelar este protocolo? O atendimento
                  será encerrado sem possibilidade de novas mensagens.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={statusBusy}
                    onClick={() => void handleStatusTransition('CANCELADA')}
                    className="nos-btn-secondary border-[rgba(250,250,252,0.3)]"
                  >
                    {statusBusy ? 'Cancelando...' : 'Confirmar cancelamento'}
                  </button>
                  <button
                    type="button"
                    disabled={statusBusy}
                    onClick={() => setPendingAction(null)}
                    className="nos-btn-secondary"
                  >
                    Voltar
                  </button>
                </div>
              </div>
            ) : null}

            {statusError ? (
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
                <span>{statusError}</span>
              </div>
            ) : null}
          </section>
        ) : null}
      </article>

      <section
        aria-label="Andamento e mensagens"
        className="nos-card flex flex-col gap-4 p-5"
      >
        <div className="flex items-center gap-2">
          <MessageSquare
            size={18}
            strokeWidth={1.75}
            aria-hidden="true"
            className="text-[var(--nos-blue-text)]"
          />
          <h3 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
            Mensagens do protocolo
          </h3>
        </div>

        {messages.length === 0 ? (
          <p className="m-0 text-[14px] text-[var(--nos-ink-secondary)]">
            Nenhuma mensagem registrada neste protocolo ainda.
          </p>
        ) : (
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {messages.map((msg) => {
              const isMine = msg.senderUsername === currentUsername;
              return (
                <li
                  key={msg.id}
                  className={[
                    'rounded-[14px] border p-3.5',
                    isMine
                      ? 'border-[rgba(255,133,184,0.24)] bg-[var(--nos-elevated)]'
                      : 'border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)]',
                  ].join(' ')}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold text-[var(--nos-ink-primary)]">
                        {msg.senderDisplayName}
                      </span>
                      {msg.aiAssisted ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--nos-blue-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--nos-blue-text)]">
                          <Sparkles
                            size={12}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>Assistida por IA</span>
                        </span>
                      ) : null}
                    </div>
                    <time className="tabular-nums-nos text-[12px] text-[var(--nos-ink-secondary)]">
                      {formatDateTimePtBr(msg.createdAt)}
                    </time>
                  </div>
                  <p className="m-0 mt-2 whitespace-pre-wrap text-[15px] leading-[1.5] text-[var(--nos-ink-primary)]">
                    {msg.body}
                  </p>
                </li>
              );
            })}
          </ol>
        )}

        {isTerminal ? (
          <p className="m-0 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3.5 py-3 text-[14px] text-[var(--nos-ink-secondary)]">
            Protocolo encerrado — este atendimento não aceita novas mensagens.
          </p>
        ) : (
          <div className="flex flex-col gap-4 border-t border-[var(--nos-border-subtle)] pt-4">
            {isRespondent ? (
              <div className="flex flex-col gap-3 rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-4">
                <div className="flex flex-col gap-1">
                  <p className="m-0 flex items-center gap-1.5 text-[14px] font-semibold text-[var(--nos-ink-primary)]">
                    <Sparkles
                      size={16}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="text-[var(--nos-blue-text)]"
                    />
                    <span>Sugestões de resposta</span>
                  </p>
                  <p className="m-0 text-[13px] text-[var(--nos-ink-secondary)]">
                    Escolha o tom e clique em um rascunho para editar antes de
                    enviar.
                  </p>
                </div>

                <div
                  role="group"
                  aria-label="Tom da resposta assistida por IA"
                  className="flex flex-wrap gap-2"
                >
                  {SAC_REPLY_TONES.map((tone) => {
                    const selected = selectedTone === tone;
                    return (
                      <button
                        key={tone}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSelectedTone(tone)}
                        className={[
                          'min-h-[44px] cursor-pointer rounded-[10px] border px-3 text-[13px] font-medium transition-colors',
                          selected
                            ? 'border-[rgba(125,211,252,0.45)] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]'
                            : 'border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
                        ].join(' ')}
                      >
                        {SAC_REPLY_TONE_LABELS[tone]}
                      </button>
                    );
                  })}
                </div>

                <div>
                  <button
                    type="button"
                    disabled={generatingAi}
                    onClick={() => void handleGenerateAiReply()}
                    className="nos-btn-secondary text-[14px]"
                  >
                    <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>
                      {generatingAi
                        ? 'Gerando rascunhos...'
                        : 'Resposta assistida por IA'}
                    </span>
                  </button>
                </div>

                {aiError ? (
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
                    <span>{aiError}</span>
                  </div>
                ) : null}

                {aiDrafts.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    <p className="m-0 text-[12px] font-medium text-[var(--nos-ink-secondary)]">
                      Clique em uma opção para inserir na resposta:
                    </p>
                    {aiDrafts.map((draft, idx) => (
                      <button
                        key={`${idx}-${draft.slice(0, 24)}`}
                        type="button"
                        onClick={() => handleSelectDraft(draft)}
                        className="min-h-[44px] w-full cursor-pointer rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] px-3.5 py-3 text-left text-[14px] leading-[1.45] text-[var(--nos-ink-primary)] transition-colors hover:border-[rgba(125,211,252,0.4)] hover:bg-[var(--nos-elevated)]"
                      >
                        {draft}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            <form
              onSubmit={(e) => void handleSendMessage(e)}
              className="flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="sac-reply-body"
                  className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
                >
                  Sua resposta
                </label>
                {aiAssisted ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--nos-blue-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-blue-text)]">
                    <Sparkles size={12} strokeWidth={1.75} aria-hidden="true" />
                    <span>Rascunho de IA inserido</span>
                  </span>
                ) : null}
              </div>

              <textarea
                ref={replyTextareaRef}
                id="sac-reply-body"
                rows={3}
                maxLength={4000}
                value={replyBody}
                onChange={(e) => {
                  const next = e.target.value;
                  setReplyBody(next);
                  if (next.trim().length === 0) {
                    setAiAssisted(false);
                  }
                }}
                placeholder={
                  isRespondent
                    ? 'Escreva sua resposta formal ou carinhosa...'
                    : 'Envie um complemento ou observação neste protocolo...'
                }
                className="nos-input min-h-[96px] resize-y"
              />

              {messageError ? (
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
                  <span>{messageError}</span>
                </div>
              ) : null}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={sendingMessage}
                  className="nos-btn-primary"
                >
                  <Send size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {sendingMessage ? 'Enviando...' : 'Enviar mensagem'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        )}
      </section>

      <section
        aria-label="Histórico de status"
        className="nos-card flex flex-col gap-4 p-5"
      >
        <div className="flex items-center gap-2">
          <History
            size={18}
            strokeWidth={1.75}
            aria-hidden="true"
            className="text-[var(--nos-ink-secondary)]"
          />
          <h3 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
            Histórico do protocolo
          </h3>
        </div>

        <ol className="m-0 flex list-none flex-col gap-3 p-0">
          {history.map((entry) => (
            <li
              key={entry.id}
              className="flex items-start gap-3 border-l border-[var(--nos-border-subtle)] pl-3.5"
            >
              <Clock
                size={15}
                strokeWidth={1.75}
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-[var(--nos-ink-secondary)]"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="m-0 text-[14px] text-[var(--nos-ink-primary)]">
                  {entry.fromStatus === null
                    ? `Protocolo aberto (${SAC_STATUS_LABELS[entry.toStatus]})`
                    : `${SAC_STATUS_LABELS[entry.fromStatus]} → ${SAC_STATUS_LABELS[entry.toStatus]}`}
                </p>
                <p className="tabular-nums-nos m-0 text-[12px] text-[var(--nos-ink-secondary)]">
                  @{entry.changedByUsername} ·{' '}
                  {formatDateTimePtBr(entry.createdAt)}
                </p>
                {entry.note ? (
                  <p className="m-0 mt-1 whitespace-pre-wrap text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
                    “{entry.note}”
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
