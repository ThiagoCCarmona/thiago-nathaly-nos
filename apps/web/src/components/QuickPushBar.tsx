import type {
  NotificationLogDto,
  QuickNotificationDto,
  QuickNotificationIcon,
} from '@nos/shared';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coffee,
  Flame,
  Heart,
  MessageCircle,
  Moon,
  Phone,
  Send,
  Settings2,
  Sparkles,
  Sun,
  type LucideIcon,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Link } from 'react-router-dom';
import { ApiError, apiFetch } from '../lib/api';

export interface QuickNotificationIconOption {
  value: QuickNotificationIcon;
  label: string;
  Icon: LucideIcon;
}

export const QUICK_NOTIFICATION_ICON_OPTIONS: readonly QuickNotificationIconOption[] =
  [
    { value: 'heart', label: 'Coração', Icon: Heart },
    { value: 'sparkles', label: 'Brilho', Icon: Sparkles },
    { value: 'phone', label: 'Ligação', Icon: Phone },
    { value: 'message', label: 'Mensagem', Icon: MessageCircle },
    { value: 'sun', label: 'Sol', Icon: Sun },
    { value: 'moon', label: 'Lua', Icon: Moon },
    { value: 'coffee', label: 'Café', Icon: Coffee },
    { value: 'flame', label: 'Chama', Icon: Flame },
  ] as const;

const ICON_MAP = new Map<QuickNotificationIcon, LucideIcon>(
  QUICK_NOTIFICATION_ICON_OPTIONS.map((opt) => [opt.value, opt.Icon]),
);

export function QuickNotificationIconGlyph({
  icon,
  size = 16,
  className = '',
}: {
  icon: QuickNotificationIcon;
  size?: number;
  className?: string;
}) {
  const Icon = ICON_MAP.get(icon) ?? Heart;
  return (
    <Icon
      size={size}
      strokeWidth={1.75}
      aria-hidden="true"
      className={className}
    />
  );
}

export function QuickPushBar() {
  const [presets, setPresets] = useState<QuickNotificationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customBody, setCustomBody] = useState('');
  const [sendingCustom, setSendingCustom] = useState(false);

  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearFeedbackTimer = useCallback(() => {
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  }, []);

  const showSentFeedback = useCallback(
    (message: string) => {
      clearFeedbackTimer();
      setSentMessage(message);
      feedbackTimerRef.current = setTimeout(() => {
        setSentMessage(null);
        feedbackTimerRef.current = null;
      }, 4500);
    },
    [clearFeedbackTimer],
  );

  useEffect(() => clearFeedbackTimer, [clearFeedbackTimer]);

  const loadPresets = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ presets: QuickNotificationDto[] }>(
        '/api/notifications/presets',
      );
      setPresets(res.presets);
    } catch (err) {
      setLoadError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar os atalhos de notificação.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPresets();
  }, [loadPresets]);

  async function handleSendPreset(preset: QuickNotificationDto) {
    if (sendingId || sendingCustom) {
      return;
    }
    setActionError(null);
    setSendingId(preset.id);
    try {
      const log = await apiFetch<NotificationLogDto>(
        `/api/notifications/presets/${preset.id}/send`,
        { method: 'POST' },
      );
      showSentFeedback(
        `Aviso "${log.title}" enviado para ${log.recipientDisplayName}.`,
      );
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível enviar o aviso agora.',
      );
    } finally {
      setSendingId(null);
    }
  }

  async function handleSendCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = customTitle.trim();
    const body = customBody.trim();
    if (!title || !body) {
      setActionError('Preencha o título e a mensagem do aviso.');
      return;
    }

    setActionError(null);
    setSendingCustom(true);
    try {
      const log = await apiFetch<NotificationLogDto>(
        '/api/notifications/custom',
        {
          method: 'POST',
          body: JSON.stringify({ title, body }),
        },
      );
      setCustomTitle('');
      setCustomBody('');
      setCustomOpen(false);
      showSentFeedback(
        `Mensagem "${log.title}" enviada para ${log.recipientDisplayName}.`,
      );
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível enviar a mensagem agora.',
      );
    } finally {
      setSendingCustom(false);
    }
  }

  return (
    <section
      aria-label="Notificações rápidas"
      className="nos-card flex flex-col gap-3 p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]">
            <Bell size={16} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <h2 className="font-display m-0 text-[18px] font-semibold tracking-[-0.01em] text-[var(--nos-ink-primary)]">
            Toque rápido
          </h2>
        </div>

        <Link
          to="/app/hub/notificacoes"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] px-2.5 text-[13px] font-medium text-[var(--nos-ink-secondary)] transition-colors hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)]"
        >
          <Settings2 size={15} strokeWidth={1.75} aria-hidden="true" />
          <span>Configurar</span>
        </Link>
      </div>

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] leading-[1.45] text-[var(--nos-ink-primary)]"
        >
          <span className="flex items-center gap-2">
            <AlertCircle
              size={16}
              strokeWidth={1.75}
              aria-hidden="true"
              className="shrink-0 text-[var(--nos-ink-primary)]"
            />
            <span>{loadError}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadPresets()}
            className="nos-btn-secondary px-3 text-[13px]"
          >
            Tentar novamente
          </button>
        </div>
      ) : loading ? (
        <p className="m-0 text-[13px] text-[var(--nos-ink-secondary)]">
          Carregando atalhos...
        </p>
      ) : (
        <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
          {presets.length > 0 ? (
            presets.map((preset) => {
              const busy = sendingId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={sendingId !== null || sendingCustom}
                  onClick={() => void handleSendPreset(preset)}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-4 text-[14px] font-medium whitespace-nowrap text-[var(--nos-ink-primary)] transition-colors hover:border-[rgba(255,133,184,0.4)] hover:bg-[var(--nos-elevated)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <QuickNotificationIconGlyph
                    icon={preset.icon}
                    size={15}
                    className="shrink-0 text-[var(--nos-pink-text)]"
                  />
                  <span>{busy ? 'Enviando...' : preset.title}</span>
                </button>
              );
            })
          ) : (
            <span className="text-[13px] text-[var(--nos-ink-secondary)]">
              Nenhum atalho cadastrado.
            </span>
          )}

          <button
            type="button"
            aria-expanded={customOpen}
            onClick={() => {
              setActionError(null);
              setCustomOpen((prev) => !prev);
            }}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] px-4 text-[13px] font-medium whitespace-nowrap text-[var(--nos-blue-text)] transition-colors hover:border-[rgba(125,211,252,0.4)]"
          >
            <Send size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Mensagem livre</span>
            {customOpen ? (
              <ChevronUp size={15} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <ChevronDown size={15} strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>
        </div>
      )}

      {customOpen ? (
        <form
          onSubmit={(e) => void handleSendCustom(e)}
          className="flex flex-col gap-3 rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-3.5"
        >
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="quick-push-title"
              className="text-[12px] font-medium text-[var(--nos-ink-secondary)]"
            >
              Título
            </label>
            <input
              id="quick-push-title"
              type="text"
              maxLength={80}
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Ex: Passando pra dar oi"
              className="nos-input"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="quick-push-body"
              className="text-[12px] font-medium text-[var(--nos-ink-secondary)]"
            >
              Mensagem
            </label>
            <input
              id="quick-push-body"
              type="text"
              maxLength={240}
              value={customBody}
              onChange={(e) => setCustomBody(e.target.value)}
              placeholder="Escreva um aviso rápido..."
              className="nos-input"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setActionError(null);
                setCustomOpen(false);
              }}
              className="nos-btn-secondary px-3.5 text-[13px]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={sendingCustom || sendingId !== null}
              className="nos-btn-primary px-4 text-[14px]"
            >
              <Send size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>{sendingCustom ? 'Enviando...' : 'Enviar aviso'}</span>
            </button>
          </div>
        </form>
      ) : null}

      {actionError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] leading-[1.45] text-[var(--nos-ink-primary)]"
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

      {sentMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 rounded-[12px] bg-[var(--nos-green-soft)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--nos-green-text)]"
        >
          <CheckCircle2
            size={16}
            strokeWidth={1.75}
            aria-hidden="true"
            className="shrink-0"
          />
          <span>{sentMessage}</span>
        </div>
      ) : null}
    </section>
  );
}
