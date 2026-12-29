import type {
  NotificationLogDto,
  QuickNotificationDto,
  QuickNotificationIcon,
} from '@nos/shared';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  BellOff,
  CheckCircle2,
  Edit3,
  Info,
  Plus,
  PlusSquare,
  Send,
  Share,
  Smartphone,
  Trash2,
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
import {
  QUICK_NOTIFICATION_ICON_OPTIONS,
  QuickNotificationIconGlyph,
} from '../components/QuickPushBar';
import { useRealtime } from '../context/RealtimeContext';
import { ApiError, apiFetch } from '../lib/api';
import {
  getExistingPushSubscription,
  getPushSupportState,
  subscribeToWebPush,
  unsubscribeFromWebPush,
  type PushSupportState,
} from '../lib/push';

const HISTORY_LIMIT = 50;

interface PresetFormState {
  title: string;
  body: string;
  icon: QuickNotificationIcon;
}

const EMPTY_PRESET_FORM: PresetFormState = {
  title: '',
  body: '',
  icon: 'heart',
};

function formatCategoryLabel(category: string): string {
  switch (category) {
    case 'quick_preset':
      return 'Toque rápido';
    case 'custom':
      return 'Mensagem livre';
    case 'chat':
      return 'Chat';
    case 'geofence_enter':
      return 'Chegada';
    case 'geofence_exit':
      return 'Saída';
    default:
      return 'Aviso';
  }
}

function formatHistoryTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function mergeHistoryItem(
  existing: NotificationLogDto[],
  incoming: NotificationLogDto,
): NotificationLogDto[] {
  const withoutDuplicate = existing.filter((item) => item.id !== incoming.id);
  return [incoming, ...withoutDuplicate].slice(0, HISTORY_LIMIT);
}

export function NotificationsPage() {
  const { subscribe } = useRealtime();

  const [supportState, setSupportState] = useState<PushSupportState>(() =>
    getPushSupportState(),
  );

  // Device push state
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [vapidLoaded, setVapidLoaded] = useState(false);
  const [vapidError, setVapidError] = useState<string | null>(null);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);

  // Data loading state
  const [presets, setPresets] = useState<QuickNotificationDto[]>([]);
  const [history, setHistory] = useState<NotificationLogDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Feedback banner
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Custom push form state
  const [customTitle, setCustomTitle] = useState('');
  const [customBody, setCustomBody] = useState('');
  const [sendingCustom, setSendingCustom] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);

  // Preset CRUD state
  const [presetFormOpen, setPresetFormOpen] = useState(false);
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [presetForm, setPresetForm] =
    useState<PresetFormState>(EMPTY_PRESET_FORM);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetError, setPresetError] = useState<string | null>(null);
  const [busyPresetId, setBusyPresetId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const clearStatusTimer = useCallback(() => {
    if (statusTimerRef.current !== null) {
      clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
  }, []);

  const showStatus = useCallback(
    (message: string) => {
      clearStatusTimer();
      setStatusMessage(message);
      statusTimerRef.current = setTimeout(() => {
        setStatusMessage(null);
        statusTimerRef.current = null;
      }, 4500);
    },
    [clearStatusTimer],
  );

  useEffect(() => clearStatusTimer, [clearStatusTimer]);

  const loadDeviceState = useCallback(async () => {
    if (getPushSupportState() !== 'ready') {
      setVapidLoaded(true);
      return;
    }
    setVapidError(null);
    try {
      const [vapidRes, existingSub] = await Promise.all([
        apiFetch<{ publicKey: string | null }>('/api/push/vapid-public-key'),
        getExistingPushSubscription(),
      ]);
      setVapidPublicKey(vapidRes.publicKey);
      setIsSubscribed(Boolean(existingSub));
    } catch (err) {
      setVapidError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível verificar a chave push do servidor.',
      );
    } finally {
      setVapidLoaded(true);
    }
  }, []);

  const loadNotificationsData = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const [presetsRes, historyRes] = await Promise.all([
        apiFetch<{ presets: QuickNotificationDto[] }>(
          '/api/notifications/presets',
        ),
        apiFetch<{ history: NotificationLogDto[] }>(
          `/api/notifications/history?limit=${HISTORY_LIMIT}`,
        ),
      ]);
      setPresets(presetsRes.presets);
      setHistory(historyRes.history);
    } catch (err) {
      setLoadError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar as notificações agora.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDeviceState();
    void loadNotificationsData();
  }, [loadDeviceState, loadNotificationsData]);

  useEffect(() => {
    return subscribe('notification_received', (event) => {
      setHistory((prev) => mergeHistoryItem(prev, event.notification));
    });
  }, [subscribe]);

  async function handleEnablePush() {
    if (!vapidPublicKey) {
      return;
    }
    setPushError(null);
    setPushBusy(true);
    try {
      await subscribeToWebPush(vapidPublicKey);
      setIsSubscribed(true);
      showStatus('Notificações ativadas neste aparelho.');
    } catch (err) {
      setPushError(
        err instanceof Error
          ? err.message
          : 'Não foi possível ativar as notificações neste aparelho.',
      );
    } finally {
      setSupportState(getPushSupportState());
      setPushBusy(false);
    }
  }

  async function handleDisablePush() {
    setPushError(null);
    setPushBusy(true);
    try {
      await unsubscribeFromWebPush();
      setIsSubscribed(false);
      showStatus('Notificações desativadas neste aparelho.');
    } catch (err) {
      setPushError(
        err instanceof Error
          ? err.message
          : 'Não foi possível desativar as notificações agora.',
      );
    } finally {
      setSupportState(getPushSupportState());
      setPushBusy(false);
    }
  }

  async function handleSendCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = customTitle.trim();
    const body = customBody.trim();
    if (!title || !body) {
      setCustomError('Preencha o título e a mensagem para enviar.');
      return;
    }

    setCustomError(null);
    setSendingCustom(true);
    try {
      const log = await apiFetch<NotificationLogDto>(
        '/api/notifications/custom',
        {
          method: 'POST',
          body: JSON.stringify({ title, body }),
        },
      );
      setHistory((prev) => mergeHistoryItem(prev, log));
      setCustomTitle('');
      setCustomBody('');
      showStatus(
        `Aviso "${log.title}" enviado para ${log.recipientDisplayName}.`,
      );
    } catch (err) {
      setCustomError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível enviar a mensagem agora.',
      );
    } finally {
      setSendingCustom(false);
    }
  }

  function openCreatePreset() {
    setPresetError(null);
    setEditingPresetId(null);
    setPresetForm(EMPTY_PRESET_FORM);
    setPresetFormOpen(true);
  }

  function openEditPreset(preset: QuickNotificationDto) {
    setPresetError(null);
    setEditingPresetId(preset.id);
    setPresetForm({
      title: preset.title,
      body: preset.body,
      icon: preset.icon,
    });
    setPresetFormOpen(true);
  }

  function closePresetForm() {
    setPresetError(null);
    setPresetFormOpen(false);
    setEditingPresetId(null);
    setPresetForm(EMPTY_PRESET_FORM);
  }

  async function handleSavePreset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = presetForm.title.trim();
    const body = presetForm.body.trim();
    if (!title || !body) {
      setPresetError('Preencha o título e a mensagem do atalho.');
      return;
    }

    setPresetError(null);
    setSavingPreset(true);
    try {
      if (editingPresetId) {
        const updated = await apiFetch<QuickNotificationDto>(
          `/api/notifications/presets/${editingPresetId}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              title,
              body,
              icon: presetForm.icon,
            }),
          },
        );
        setPresets((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item)),
        );
        showStatus(`Atalho "${updated.title}" atualizado.`);
      } else {
        const created = await apiFetch<QuickNotificationDto>(
          '/api/notifications/presets',
          {
            method: 'POST',
            body: JSON.stringify({
              title,
              body,
              icon: presetForm.icon,
              sortOrder: presets.length,
            }),
          },
        );
        setPresets((prev) => [...prev, created]);
        showStatus(`Atalho "${created.title}" criado.`);
      }
      closePresetForm();
    } catch (err) {
      setPresetError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar o atalho.',
      );
    } finally {
      setSavingPreset(false);
    }
  }

  async function handleSendPreset(preset: QuickNotificationDto) {
    setPresetError(null);
    setBusyPresetId(preset.id);
    try {
      const log = await apiFetch<NotificationLogDto>(
        `/api/notifications/presets/${preset.id}/send`,
        { method: 'POST' },
      );
      setHistory((prev) => mergeHistoryItem(prev, log));
      showStatus(
        `Aviso "${log.title}" enviado para ${log.recipientDisplayName}.`,
      );
    } catch (err) {
      setPresetError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível enviar o atalho agora.',
      );
    } finally {
      setBusyPresetId(null);
    }
  }

  async function handleDeletePreset(preset: QuickNotificationDto) {
    setPresetError(null);
    setBusyPresetId(preset.id);
    try {
      await apiFetch<{ ok: boolean }>(
        `/api/notifications/presets/${preset.id}`,
        { method: 'DELETE' },
      );
      setPresets((prev) => prev.filter((item) => item.id !== preset.id));
      setConfirmDeleteId(null);
      if (editingPresetId === preset.id) {
        closePresetForm();
      }
      showStatus(`Atalho "${preset.title}" excluído.`);
    } catch (err) {
      setPresetError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível excluir o atalho.',
      );
    } finally {
      setBusyPresetId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <Link
          to="/app/hub"
          className="inline-flex min-h-[44px] w-fit items-center gap-1.5 rounded-[12px] px-2 -ml-2 text-[14px] font-medium text-[var(--nos-ink-secondary)] transition-colors hover:bg-[var(--nos-surface)] hover:text-[var(--nos-ink-primary)]"
        >
          <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>Voltar ao Hub</span>
        </Link>

        <div className="flex flex-col gap-1">
          <p className="m-0 text-[12px] font-medium tracking-[0.04em] text-[var(--nos-pink-text)] uppercase">
            Alertas do casal
          </p>
          <h1 className="font-display m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
            Notificações &amp; Push
          </h1>
          <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
            Ative o Web Push neste aparelho, personalize seus toques rápidos e
            acompanhe os avisos enviados em tempo real.
          </p>
        </div>
      </header>

      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 rounded-[14px] bg-[var(--nos-green-soft)] px-4 py-3 text-[14px] font-medium text-[var(--nos-green-text)]"
        >
          <CheckCircle2
            size={18}
            strokeWidth={1.75}
            aria-hidden="true"
            className="shrink-0"
          />
          <span>{statusMessage}</span>
        </div>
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
            onClick={() => void loadNotificationsData()}
            className="nos-btn-secondary px-3 text-[13px]"
          >
            Tentar novamente
          </button>
        </div>
      ) : null}

      {/* Device Push Card */}
      <section
        aria-label="Push neste aparelho"
        className="nos-card flex flex-col gap-4 p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]">
              <Smartphone size={20} strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="flex flex-col gap-1">
              <h2 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
                Push neste aparelho
              </h2>
              <p className="m-0 text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
                Receba avisos instantâneos mesmo com o aplicativo fechado.
              </p>
            </div>
          </div>

          {supportState === 'ready' && vapidLoaded ? (
            <span
              className={[
                'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium',
                isSubscribed
                  ? 'bg-[var(--nos-green-soft)] text-[var(--nos-green-text)]'
                  : 'border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-secondary)]',
              ].join(' ')}
            >
              <span
                aria-hidden="true"
                className={[
                  'h-1.5 w-1.5 rounded-full',
                  isSubscribed
                    ? 'bg-[var(--nos-green)]'
                    : 'bg-[var(--nos-ink-secondary)]',
                ].join(' ')}
              />
              {isSubscribed ? 'Ativado' : 'Desativado'}
            </span>
          ) : null}
        </div>

        {supportState === 'ios_needs_install' ? (
          <div className="flex flex-col gap-3 rounded-[14px] border border-[rgba(56,189,248,0.28)] bg-[var(--nos-blue-soft)] p-4">
            <p className="m-0 text-[14px] font-semibold text-[var(--nos-blue-text)]">
              Instale o app no iPhone 17 Pro para receber push
            </p>
            <p className="m-0 text-[13px] leading-[1.5] text-[var(--nos-ink-primary)]">
              No Safari do iOS, as notificações Web Push funcionam somente
              quando o Nós está instalado na Tela de Início:
            </p>
            <ol className="m-0 flex list-none flex-col gap-2.5 p-0 text-[13px] leading-[1.45] text-[var(--nos-ink-primary)]">
              <li className="flex items-start gap-2.5">
                <Share
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-[var(--nos-blue-text)]"
                />
                <span>
                  1. Toque em <strong>Compartilhar</strong> na barra do Safari.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <PlusSquare
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-[var(--nos-blue-text)]"
                />
                <span>
                  2. Escolha <strong>Adicionar à Tela de Início</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Bell
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-[var(--nos-blue-text)]"
                />
                <span>
                  3. Abra o Nós pela Tela de Início e toque em{' '}
                  <strong>Ativar notificações</strong>.
                </span>
              </li>
            </ol>
          </div>
        ) : supportState === 'denied' ? (
          <div className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-3 text-[13px] leading-[1.45] text-[var(--nos-ink-primary)]">
            <BellOff
              size={17}
              strokeWidth={1.75}
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
            />
            <span>
              As notificações estão bloqueadas para este site. Libere a
              permissão nos Ajustes do navegador ou do aparelho e recarregue a
              página.
            </span>
          </div>
        ) : supportState === 'unsupported' ? (
          <div className="flex items-start gap-2.5 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3.5 py-3 text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
            <Info
              size={17}
              strokeWidth={1.75}
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-[var(--nos-blue-text)]"
            />
            <span>
              Este navegador não oferece suporte a notificações Web Push. Os
              avisos continuam sendo salvos no histórico e chegam ao vivo quando
              o app estiver aberto.
            </span>
          </div>
        ) : !vapidLoaded ? (
          <p className="m-0 text-[13px] text-[var(--nos-ink-secondary)]">
            Verificando suporte a push...
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {vapidError ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] text-[var(--nos-ink-primary)]"
              >
                <span className="flex items-center gap-2">
                  <AlertCircle
                    size={16}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="shrink-0"
                  />
                  <span>{vapidError}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void loadDeviceState()}
                  className="nos-btn-secondary px-3 text-[13px]"
                >
                  Tentar novamente
                </button>
              </div>
            ) : !vapidPublicKey ? (
              <div className="flex items-start gap-2.5 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3.5 py-3 text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
                <Info
                  size={17}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-[var(--nos-blue-text)]"
                />
                <span>
                  Chaves VAPID ainda não configuradas no servidor. Os toques
                  rápidos continuam funcionando no histórico e em tempo real
                  dentro do app.
                </span>
              </div>
            ) : null}

            {pushError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] leading-[1.45] text-[var(--nos-ink-primary)]"
              >
                <AlertCircle
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                />
                <span>{pushError}</span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              {isSubscribed ? (
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={() => void handleDisablePush()}
                  className="nos-btn-secondary"
                >
                  <BellOff size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {pushBusy ? 'Desativando...' : 'Desativar notificações'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={pushBusy || !vapidPublicKey}
                  onClick={() => void handleEnablePush()}
                  className="nos-btn-primary"
                >
                  <Bell size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {pushBusy ? 'Ativando...' : 'Ativar notificações'}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Custom Push Composer */}
      <section
        aria-label="Mensagem personalizada"
        className="nos-card flex flex-col gap-4 p-5"
      >
        <div className="flex flex-col gap-1">
          <h2 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
            Mensagem personalizada
          </h2>
          <p className="m-0 text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
            Envie um alerta pontual agora com título e mensagem livres.
          </p>
        </div>

        <form
          onSubmit={(e) => void handleSendCustom(e)}
          className="flex flex-col gap-3.5"
        >
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="custom-push-title"
              className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
            >
              Título
            </label>
            <input
              id="custom-push-title"
              type="text"
              maxLength={80}
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Ex: Cheguei bem"
              className="nos-input"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="custom-push-body"
              className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
            >
              Mensagem
            </label>
            <textarea
              id="custom-push-body"
              rows={2}
              maxLength={240}
              value={customBody}
              onChange={(e) => setCustomBody(e.target.value)}
              placeholder="Escreva a mensagem que aparecerá no aviso..."
              className="nos-input min-h-[76px] resize-y"
            />
            <span className="tabular-nums-nos text-right text-[12px] text-[var(--nos-ink-secondary)]">
              {customBody.length} / 240
            </span>
          </div>

          {customError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] leading-[1.45] text-[var(--nos-ink-primary)]"
            >
              <AlertCircle
                size={16}
                strokeWidth={1.75}
                aria-hidden="true"
                className="mt-0.5 shrink-0"
              />
              <span>{customError}</span>
            </div>
          ) : null}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sendingCustom}
              className="nos-btn-primary w-full sm:w-auto"
            >
              <Send size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>{sendingCustom ? 'Enviando...' : 'Enviar agora'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Quick Presets CRUD */}
      <section
        aria-label="Atalhos rápidos"
        className="nos-card flex flex-col gap-4 p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
              Atalhos rápidos
            </h2>
            <p className="m-0 text-[13px] text-[var(--nos-ink-secondary)]">
              Botões de 1 toque exibidos na tela inicial.
            </p>
          </div>

          <button
            type="button"
            onClick={openCreatePreset}
            className="nos-btn-secondary px-3.5 text-[13px]"
          >
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>Novo atalho</span>
          </button>
        </div>

        {presetFormOpen ? (
          <form
            onSubmit={(e) => void handleSavePreset(e)}
            className="flex flex-col gap-3.5 rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display m-0 text-[16px] font-semibold text-[var(--nos-ink-primary)]">
                {editingPresetId ? 'Editar atalho' : 'Novo atalho'}
              </h3>
              <button
                type="button"
                aria-label="Fechar formulário de atalho"
                onClick={closePresetForm}
                className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)]"
              >
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="preset-title"
                className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
              >
                Título do atalho
              </label>
              <input
                id="preset-title"
                type="text"
                maxLength={80}
                value={presetForm.title}
                onChange={(e) =>
                  setPresetForm((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="Ex: Tô com saudade"
                className="nos-input"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="preset-body"
                className="text-[13px] font-medium text-[var(--nos-ink-primary)]"
              >
                Mensagem do atalho
              </label>
              <textarea
                id="preset-body"
                rows={2}
                maxLength={240}
                value={presetForm.body}
                onChange={(e) =>
                  setPresetForm((prev) => ({ ...prev, body: e.target.value }))
                }
                placeholder="Texto exibido na notificação..."
                className="nos-input min-h-[72px] resize-y"
              />
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-[13px] font-medium text-[var(--nos-ink-primary)]">
                Ícone
              </span>
              <div
                role="group"
                aria-label="Ícone do atalho"
                className="grid grid-cols-4 gap-2 lg:grid-cols-8"
              >
                {QUICK_NOTIFICATION_ICON_OPTIONS.map(({ value, label, Icon }) => {
                  const selected = presetForm.icon === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-label={label}
                      aria-pressed={selected}
                      onClick={() =>
                        setPresetForm((prev) => ({ ...prev, icon: value }))
                      }
                      className={[
                        'inline-flex min-h-[44px] items-center justify-center rounded-[12px] border transition-colors',
                        selected
                          ? 'border-[var(--nos-pink-text)] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]'
                          : 'border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)]',
                      ].join(' ')}
                    >
                      <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>

            {presetError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] text-[var(--nos-ink-primary)]"
              >
                <AlertCircle
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                />
                <span>{presetError}</span>
              </div>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--nos-border-subtle)] pt-3">
              <button
                type="button"
                onClick={closePresetForm}
                className="nos-btn-secondary px-4 text-[14px]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingPreset}
                className="nos-btn-primary"
              >
                {savingPreset
                  ? 'Salvando...'
                  : editingPresetId
                    ? 'Salvar atalho'
                    : 'Criar atalho'}
              </button>
            </div>
          </form>
        ) : presetError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] text-[var(--nos-ink-primary)]"
          >
            <AlertCircle
              size={16}
              strokeWidth={1.75}
              aria-hidden="true"
              className="mt-0.5 shrink-0"
            />
            <span>{presetError}</span>
          </div>
        ) : null}

        {loading ? (
          <p className="m-0 text-[14px] text-[var(--nos-ink-secondary)]">
            Carregando atalhos...
          </p>
        ) : loadError && presets.length === 0 ? null : presets.length === 0 ? (
          <p className="m-0 text-[14px] text-[var(--nos-ink-secondary)]">
            Nenhum atalho cadastrado. Crie o primeiro acima para enviar em 1
            toque.
          </p>
        ) : (
          <ul className="m-0 list-none divide-y divide-[var(--nos-border-subtle)] p-0">
            {presets.map((preset) => {
              const busy = busyPresetId === preset.id;
              const confirmingDelete = confirmDeleteId === preset.id;
              return (
                <li
                  key={preset.id}
                  className="flex flex-col gap-3 py-3.5 first:pt-1 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]">
                      <QuickNotificationIconGlyph
                        icon={preset.icon}
                        size={18}
                      />
                    </span>
                    <div className="min-w-0">
                      <p className="m-0 text-[15px] font-semibold leading-tight text-[var(--nos-ink-primary)]">
                        {preset.title}
                      </p>
                      <p className="m-0 mt-1 text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
                        {preset.body}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    {confirmingDelete ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="nos-btn-secondary px-3 text-[13px]"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeletePreset(preset)}
                          className="min-h-[44px] rounded-[12px] bg-[var(--nos-ink-primary)] px-3.5 text-[13px] font-semibold text-[var(--nos-canvas)] disabled:opacity-45"
                        >
                          {busy ? 'Excluindo...' : 'Confirmar exclusão'}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Enviar atalho ${preset.title}`}
                          onClick={() => void handleSendPreset(preset)}
                          className="nos-btn-secondary px-3 text-[13px]"
                        >
                          <Send
                            size={15}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>{busy ? 'Enviando...' : 'Enviar'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Editar atalho ${preset.title}`}
                          onClick={() => openEditPreset(preset)}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)] disabled:opacity-45"
                        >
                          <Edit3
                            size={16}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Excluir atalho ${preset.title}`}
                          onClick={() => setConfirmDeleteId(preset.id)}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)] disabled:opacity-45"
                        >
                          <Trash2
                            size={16}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* History Log */}
      <section
        aria-label="Histórico recente"
        className="nos-card flex flex-col gap-3 p-5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
            Histórico recente
          </h2>
          <span className="tabular-nums-nos text-[12px] text-[var(--nos-ink-secondary)]">
            {history.length} {history.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>

        {loading ? (
          <p className="m-0 text-[14px] text-[var(--nos-ink-secondary)]">
            Carregando histórico...
          </p>
        ) : loadError && history.length === 0 ? null : history.length === 0 ? (
          <p className="m-0 text-[14px] text-[var(--nos-ink-secondary)]">
            Nenhuma notificação enviada ainda.
          </p>
        ) : (
          <ul className="m-0 list-none divide-y divide-[var(--nos-border-subtle)] p-0">
            {history.map((item) => (
              <li key={item.id} className="flex flex-col gap-1.5 py-3.5 first:pt-1 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-semibold text-[var(--nos-ink-primary)]">
                      {item.title}
                    </span>
                    <span className="rounded-full bg-[var(--nos-elevated)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--nos-blue-text)]">
                      {formatCategoryLabel(item.category)}
                    </span>
                  </div>
                  <time
                    dateTime={item.createdAt}
                    className="tabular-nums-nos text-[12px] text-[var(--nos-ink-secondary)]"
                  >
                    {formatHistoryTimestamp(item.createdAt)}
                  </time>
                </div>

                <p className="m-0 text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
                  {item.body}
                </p>

                <p className="m-0 text-[12px] text-[var(--nos-ink-secondary)]">
                  {item.senderDisplayName ?? 'Sistema'} →{' '}
                  {item.recipientDisplayName}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
