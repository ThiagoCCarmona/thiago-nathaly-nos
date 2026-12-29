import {
  isSafeHttpUrl,
  parseHhmmToMinutes,
  type CoupleUsername,
  type CoupleWindowSettings,
  type GoogleCalendarStatusDto,
} from '@nos/shared';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Link2,
  Unlink,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';

const HOLIDAY_CALENDAR_RE = /#holiday@group\.v\.calendar\.google\.com$/i;

function resolveCalendarIdAlias(id: string, primaryCalId: string): string {
  return id === 'primary' ? primaryCalId : id;
}

const PARTNER_NAMES: Record<CoupleUsername, string> = {
  thiago: 'Thiago',
  nathaly: 'Nathaly',
};

interface GoogleCalendarSettingsCardProps {
  status: GoogleCalendarStatusDto | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onStatusChange: (next: GoogleCalendarStatusDto) => void;
  onMonthRefresh: (refresh?: boolean) => void;
  redirectToUrl?: (url: string) => void;
}

function deriveResolvedPrefs(status: GoogleCalendarStatusDto | null): {
  targetCalendarId: string;
  freebusyCalendarIds: string[];
  shareEventTitles: boolean;
} {
  if (!status) {
    return {
      targetCalendarId: 'primary',
      freebusyCalendarIds: ['primary'],
      shareEventTitles: true,
    };
  }
  const primaryCalId =
    status.calendars.find((cal) => cal.primary)?.id ?? 'primary';
  return {
    targetCalendarId: resolveCalendarIdAlias(
      status.targetCalendarId ?? 'primary',
      primaryCalId,
    ),
    freebusyCalendarIds: Array.from(
      new Set(
        status.freebusyCalendarIds.map((id) =>
          resolveCalendarIdAlias(id, primaryCalId),
        ),
      ),
    ),
    shareEventTitles: status.shareEventTitles ?? true,
  };
}

export function GoogleCalendarSettingsCard({
  status,
  loading,
  error,
  onRetry,
  onStatusChange,
  onMonthRefresh,
  redirectToUrl,
}: GoogleCalendarSettingsCardProps) {
  const { user } = useAuth();
  const mountedRef = useRef(true);

  const initialPrefs = deriveResolvedPrefs(status);
  const [targetCalendarId, setTargetCalendarId] = useState(
    initialPrefs.targetCalendarId,
  );
  const [freebusyCalendarIds, setFreebusyCalendarIds] = useState<string[]>(
    initialPrefs.freebusyCalendarIds,
  );
  const [shareEventTitles, setShareEventTitles] = useState<boolean>(
    initialPrefs.shareEventTitles,
  );
  const [windowsDraft, setWindowsDraft] = useState<CoupleWindowSettings>(
    status?.windows ?? {
      weekdayFreeStart: '18:00',
      weekdayFreeEnd: '23:00',
      weekendFreeStart: '09:00',
      weekendFreeEnd: '23:00',
    },
  );

  const [connecting, setConnecting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [savingWindows, setSavingWindows] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const prefsSyncKey = status
    ? `${status.targetCalendarId ?? 'primary'}::${status.freebusyCalendarIds.join('|')}::${status.shareEventTitles ? 1 : 0}::${status.calendars.map((cal) => `${cal.id}:${cal.primary ? 1 : 0}`).join('|')}`
    : '';
  const [prevPrefsSyncKey, setPrevPrefsSyncKey] = useState(prefsSyncKey);
  if (status && prefsSyncKey !== prevPrefsSyncKey) {
    setPrevPrefsSyncKey(prefsSyncKey);
    const resolved = deriveResolvedPrefs(status);
    setTargetCalendarId(resolved.targetCalendarId);
    setFreebusyCalendarIds(resolved.freebusyCalendarIds);
    setShareEventTitles(resolved.shareEventTitles);
  }

  const windowsSyncKey = status
    ? `${status.windows.weekdayFreeStart}-${status.windows.weekdayFreeEnd}|${status.windows.weekendFreeStart}-${status.windows.weekendFreeEnd}`
    : '';
  const [prevWindowsSyncKey, setPrevWindowsSyncKey] = useState(windowsSyncKey);
  if (status && windowsSyncKey !== prevWindowsSyncKey) {
    setPrevWindowsSyncKey(windowsSyncKey);
    setWindowsDraft(status.windows);
  }

  const currentPartner =
    status?.partners.find((p) => p.username === user?.username) ?? null;
  const isConnected = Boolean(currentPartner?.connected);

  async function handleConnect() {
    setActionError(null);
    setActionSuccess(null);
    setConnecting(true);
    try {
      const res = await apiFetch<{ url: string }>(
        '/api/calendar/google/auth-url',
      );
      if (!isSafeHttpUrl(res.url)) {
        throw new Error('URL de autorização inválida recebida do servidor.');
      }
      if (redirectToUrl) {
        redirectToUrl(res.url);
      } else {
        window.location.assign(res.url);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setActionError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Não foi possível iniciar a conexão com o Google Agenda.',
      );
    } finally {
      if (mountedRef.current) {
        setConnecting(false);
      }
    }
  }

  async function handleDisconnect() {
    setActionError(null);
    setActionSuccess(null);
    setDisconnecting(true);
    try {
      await apiFetch<{ ok: true }>('/api/calendar/google', {
        method: 'DELETE',
      });
      if (!mountedRef.current) return;
      setConfirmDisconnect(false);
      setActionSuccess('Google Agenda desconectado.');
      onRetry();
      onMonthRefresh(true);
    } catch (err) {
      if (!mountedRef.current) return;
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível desconectar o Google Agenda agora.',
      );
    } finally {
      if (mountedRef.current) {
        setDisconnecting(false);
      }
    }
  }

  function toggleFreebusyCalendar(calendarId: string) {
    setFreebusyCalendarIds((prev) =>
      prev.includes(calendarId)
        ? prev.filter((id) => id !== calendarId)
        : [...prev, calendarId],
    );
  }

  async function handleSavePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionError(null);
    setActionSuccess(null);
    setSavingPrefs(true);
    try {
      const updated = await apiFetch<GoogleCalendarStatusDto>(
        '/api/calendar/google/preferences',
        {
          method: 'PATCH',
          body: JSON.stringify({
            targetCalendarId,
            freebusyCalendarIds,
            shareEventTitles,
          }),
        },
      );
      if (!mountedRef.current) return;
      onStatusChange(updated);
      setActionSuccess('Preferências do Google Agenda salvas.');
      onMonthRefresh(true);
    } catch (err) {
      if (!mountedRef.current) return;
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar as preferências do Google Agenda.',
      );
    } finally {
      if (mountedRef.current) {
        setSavingPrefs(false);
      }
    }
  }

  async function handleSaveWindows(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionError(null);
    setActionSuccess(null);

    try {
      if (
        parseHhmmToMinutes(windowsDraft.weekdayFreeEnd) <=
        parseHhmmToMinutes(windowsDraft.weekdayFreeStart)
      ) {
        setActionError(
          'Horário final de dias úteis deve ser posterior ao inicial.',
        );
        return;
      }
      if (
        parseHhmmToMinutes(windowsDraft.weekendFreeEnd) <=
        parseHhmmToMinutes(windowsDraft.weekendFreeStart)
      ) {
        setActionError(
          'Horário final de fins de semana deve ser posterior ao inicial.',
        );
        return;
      }
    } catch {
      setActionError('Informe horários válidos no formato HH:MM.');
      return;
    }

    setSavingWindows(true);
    try {
      const updated = await apiFetch<CoupleWindowSettings>(
        '/api/calendar/windows',
        {
          method: 'PATCH',
          body: JSON.stringify(windowsDraft),
        },
      );
      if (!mountedRef.current) return;
      if (status) {
        onStatusChange({ ...status, windows: updated });
      }
      setActionSuccess('Janelas de disponibilidade atualizadas.');
      onMonthRefresh(false);
    } catch (err) {
      if (!mountedRef.current) return;
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar as janelas de disponibilidade.',
      );
    } finally {
      if (mountedRef.current) {
        setSavingWindows(false);
      }
    }
  }

  if (error && !status) {
    return (
      <section
        aria-label="Google Agenda e janelas"
        className="nos-card flex flex-col gap-3 p-5"
      >
        <h2 className="font-display m-0 text-[18px] font-semibold tracking-[-0.01em] text-[var(--nos-ink-primary)]">
          Google Agenda &amp; Janelas
        </h2>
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
          <span>{error}</span>
        </div>
        <div>
          <button
            type="button"
            onClick={onRetry}
            className="nos-btn-secondary"
          >
            Tentar novamente
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Google Agenda e janelas"
      className="nos-card flex flex-col gap-5 p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 className="font-display m-0 text-[18px] font-semibold tracking-[-0.01em] text-[var(--nos-ink-primary)]">
          Google Agenda &amp; Janelas
        </h2>
        <p className="m-0 text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
          Conecte suas contas para cruzar disponibilidade e sincronizar os eventos do casal.
        </p>
      </div>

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

      {actionSuccess ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(52,211,153,0.38)] bg-[var(--nos-green-soft)] px-3.5 py-3 text-[14px] leading-[1.4] text-[var(--nos-green-text)]"
        >
          <CheckCircle2
            size={18}
            strokeWidth={1.75}
            aria-hidden="true"
            className="mt-0.5 shrink-0"
          />
          <span>{actionSuccess}</span>
        </div>
      ) : null}

      {loading && !status ? (
        <p
          role="status"
          className="m-0 text-[14px] text-[var(--nos-ink-secondary)]"
        >
          Carregando configurações do Google Agenda...
        </p>
      ) : null}

      {status ? (
        <>
          <div className="flex flex-col gap-3">
            <ul className="m-0 list-none divide-y divide-[var(--nos-border-subtle)] overflow-hidden rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-0">
              {status.partners.map((partner) => (
                <li
                  key={partner.username}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <p className="m-0 text-[14px] font-medium text-[var(--nos-ink-primary)]">
                      {PARTNER_NAMES[partner.username]}
                    </p>
                    {partner.email ? (
                      <p className="m-0 truncate text-[12px] text-[var(--nos-ink-secondary)]">
                        {partner.email}
                      </p>
                    ) : null}
                  </div>
                  <span
                    className={
                      partner.connected
                        ? 'inline-flex items-center rounded-full border border-[rgba(52,211,153,0.40)] bg-[var(--nos-green-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-green-text)]'
                        : 'inline-flex items-center rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-ink-secondary)]'
                    }
                  >
                    {partner.connected ? 'Conectado' : 'Não conectado'}
                  </span>
                </li>
              ))}
            </ul>

            {!status.configured ? (
              <p className="m-0 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] px-3.5 py-3 text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
                Integração Google OAuth ainda não configurada no servidor. Você pode continuar usando eventos do casal e bloqueios manuais.
              </p>
            ) : isConnected ? (
              <div className="flex flex-wrap items-center gap-2">
                {!confirmDisconnect ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnect(true)}
                    disabled={disconnecting}
                    className="nos-btn-secondary"
                  >
                    <Unlink size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>Desconectar Google Agenda</span>
                  </button>
                ) : (
                  <>
                    <span className="text-[13px] text-[var(--nos-ink-secondary)]">
                      Desconectar sua conta Google?
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDisconnect()}
                      disabled={disconnecting}
                      className="nos-btn-secondary border-[rgba(250,250,252,0.32)]"
                    >
                      {disconnecting
                        ? 'Desconectando...'
                        : 'Confirmar desconexão'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDisconnect(false)}
                      disabled={disconnecting}
                      className="inline-flex min-h-[44px] items-center rounded-[12px] px-3 text-[14px] font-medium text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]"
                    >
                      Cancelar
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => void handleConnect()}
                  disabled={connecting}
                  className="nos-btn-primary"
                >
                  <Link2 size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {connecting
                      ? 'Abrindo autorização...'
                      : 'Conectar Google Agenda'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {isConnected && (status.calendarsError || status.calendars.length === 0) ? (
            <div
              role="alert"
              className="flex flex-col gap-3 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-3 text-[14px] leading-[1.45] text-[var(--nos-ink-primary)]"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle
                  size={18}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                />
                <span>
                  Não foi possível carregar suas agendas do Google. A autorização
                  pode ter expirado — tente novamente ou reconecte sua conta.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onRetry}
                  className="nos-btn-secondary"
                >
                  Tentar novamente
                </button>
                <button
                  type="button"
                  onClick={() => void handleConnect()}
                  disabled={connecting || !status.configured}
                  className="nos-btn-secondary border-[rgba(250,250,252,0.32)]"
                >
                  <Link2 size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {connecting
                      ? 'Abrindo autorização...'
                      : 'Reconectar Google Agenda'}
                  </span>
                </button>
              </div>
            </div>
          ) : isConnected && status.calendars.length > 0 ? (
            <form
              onSubmit={(e) => void handleSavePreferences(e)}
              className="flex flex-col gap-3.5 border-t border-[var(--nos-border-subtle)] pt-5"
            >
              <h3 className="font-display m-0 text-[16px] font-semibold text-[var(--nos-ink-primary)]">
                Suas agendas do Google
              </h3>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="google-target-calendar"
                  className="text-[13px] font-medium text-[var(--nos-ink-secondary)]"
                >
                  Agenda destino para eventos do casal
                </label>
                <select
                  id="google-target-calendar"
                  value={targetCalendarId}
                  onChange={(e) => setTargetCalendarId(e.target.value)}
                  className="nos-input"
                >
                  {status.calendars.map((cal) => (
                    <option key={cal.id} value={cal.id}>
                      {cal.summary}
                      {cal.primary ? ' (Principal)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
                <legend className="mb-1 text-[13px] font-medium text-[var(--nos-ink-secondary)]">
                  Agendas consideradas na disponibilidade
                </legend>
                <div className="overflow-hidden rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)]">
                  {status.calendars.map((cal) => {
                    const checked = freebusyCalendarIds.includes(cal.id);
                    const isHolidayCal = HOLIDAY_CALENDAR_RE.test(cal.id);
                    return (
                      <label
                        key={cal.id}
                        className="flex min-h-[44px] cursor-pointer items-center gap-3 border-b border-[var(--nos-border-subtle)] px-3.5 py-2 text-[14px] text-[var(--nos-ink-primary)] last:border-b-0"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleFreebusyCalendar(cal.id)}
                          className="h-4 w-4 accent-[var(--nos-blue)]"
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {cal.summary}
                        </span>
                        {cal.primary ? (
                          <span className="shrink-0 rounded-full bg-[var(--nos-blue-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--nos-blue-text)]">
                            Principal
                          </span>
                        ) : isHolidayCal ? (
                          <span className="shrink-0 rounded-full bg-[var(--nos-green-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--nos-green-text)]">
                            Feriados (não bloqueia)
                          </span>
                        ) : null}
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <label className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3.5 py-2.5 text-[14px] text-[var(--nos-ink-primary)]">
                <input
                  type="checkbox"
                  checked={shareEventTitles}
                  onChange={(e) => setShareEventTitles(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-[var(--nos-pink)]"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium">
                    Mostrar títulos dos meus compromissos para o casal
                  </span>
                  <span className="text-[12px] text-[var(--nos-ink-secondary)]">
                    Desative para exibir apenas &ldquo;Ocupado&rdquo; e o horário para o seu par.
                  </span>
                </span>
              </label>

              <div>
                <button
                  type="submit"
                  disabled={savingPrefs}
                  className="nos-btn-secondary"
                >
                  {savingPrefs ? 'Salvando...' : 'Salvar preferências'}
                </button>
              </div>
            </form>
          ) : null}

          <form
            onSubmit={(e) => void handleSaveWindows(e)}
            className="flex flex-col gap-3.5 border-t border-[var(--nos-border-subtle)] pt-5"
          >
            <div className="flex items-center gap-2">
              <Clock
                size={16}
                strokeWidth={1.75}
                aria-hidden="true"
                className="text-[var(--nos-blue-text)]"
              />
              <h3 className="font-display m-0 text-[16px] font-semibold text-[var(--nos-ink-primary)]">
                Janela livre do casal
              </h3>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="window-weekday-start"
                  className="text-[13px] font-medium text-[var(--nos-ink-secondary)]"
                >
                  Dias úteis — início
                </label>
                <input
                  id="window-weekday-start"
                  type="time"
                  required
                  value={windowsDraft.weekdayFreeStart}
                  onChange={(e) =>
                    setWindowsDraft((prev) => ({
                      ...prev,
                      weekdayFreeStart: e.target.value,
                    }))
                  }
                  className="nos-input tabular-nums-nos"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="window-weekday-end"
                  className="text-[13px] font-medium text-[var(--nos-ink-secondary)]"
                >
                  Dias úteis — fim
                </label>
                <input
                  id="window-weekday-end"
                  type="time"
                  required
                  value={windowsDraft.weekdayFreeEnd}
                  onChange={(e) =>
                    setWindowsDraft((prev) => ({
                      ...prev,
                      weekdayFreeEnd: e.target.value,
                    }))
                  }
                  className="nos-input tabular-nums-nos"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="window-weekend-start"
                  className="text-[13px] font-medium text-[var(--nos-ink-secondary)]"
                >
                  Fins de semana — início
                </label>
                <input
                  id="window-weekend-start"
                  type="time"
                  required
                  value={windowsDraft.weekendFreeStart}
                  onChange={(e) =>
                    setWindowsDraft((prev) => ({
                      ...prev,
                      weekendFreeStart: e.target.value,
                    }))
                  }
                  className="nos-input tabular-nums-nos"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="window-weekend-end"
                  className="text-[13px] font-medium text-[var(--nos-ink-secondary)]"
                >
                  Fins de semana — fim
                </label>
                <input
                  id="window-weekend-end"
                  type="time"
                  required
                  value={windowsDraft.weekendFreeEnd}
                  onChange={(e) =>
                    setWindowsDraft((prev) => ({
                      ...prev,
                      weekendFreeEnd: e.target.value,
                    }))
                  }
                  className="nos-input tabular-nums-nos"
                />
              </div>
            </div>

            <div>
              <button
                type="submit"
                disabled={savingWindows}
                className="nos-btn-secondary"
              >
                {savingWindows ? 'Salvando...' : 'Salvar janelas'}
              </button>
            </div>
          </form>
        </>
      ) : null}
    </section>
  );
}
