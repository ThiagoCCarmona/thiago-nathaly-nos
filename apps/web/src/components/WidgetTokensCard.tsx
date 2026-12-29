import type { WidgetTokenCreatedDto, WidgetTokenDto } from '@nos/shared';
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, apiFetch } from '../lib/api';

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function WidgetTokensCard() {
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);

  const [tokens, setTokens] = useState<WidgetTokenDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [label, setLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [createdToken, setCreatedToken] =
    useState<WidgetTokenCreatedDto | null>(null);
  const [copied, setCopied] = useState(false);

  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, []);

  const loadTokens = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoadError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ tokens: WidgetTokenDto[] }>(
        '/api/widget/tokens',
      );
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setTokens(res.tokens);
    } catch (err) {
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setTokens([]);
      setLoadError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar os tokens de widget.',
      );
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) {
      setActionError('Informe um nome para identificar este token.');
      return;
    }

    setActionError(null);
    setCopied(false);
    setCreating(true);
    try {
      const res = await apiFetch<WidgetTokenCreatedDto>('/api/widget/tokens', {
        method: 'POST',
        body: JSON.stringify({ label: trimmed }),
      });
      if (!mountedRef.current) return;
      setLoadError(null);
      setTokens((prev) => [res.token, ...prev]);
      setCreatedToken(res);
      setLabel('');
    } catch (err) {
      if (!mountedRef.current) return;
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível gerar o token agora.',
      );
    } finally {
      if (mountedRef.current) {
        setCreating(false);
      }
    }
  }

  async function handleCopy() {
    if (!createdToken) return;
    try {
      await navigator.clipboard.writeText(createdToken.rawToken);
      if (mountedRef.current) {
        setCopied(true);
      }
    } catch {
      if (mountedRef.current) {
        setActionError(
          'Não foi possível copiar automaticamente. Selecione e copie o token manualmente.',
        );
      }
    }
  }

  async function handleRevoke(id: string) {
    setActionError(null);
    setRevokingId(id);
    try {
      await apiFetch<{ ok: true }>(`/api/widget/tokens/${id}`, {
        method: 'DELETE',
      });
      if (!mountedRef.current) return;
      setTokens((prev) => prev.filter((item) => item.id !== id));
      setConfirmRevokeId(null);
      if (createdToken?.token.id === id) {
        setCreatedToken(null);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível revogar o token agora.',
      );
    } finally {
      if (mountedRef.current) {
        setRevokingId(null);
      }
    }
  }

  return (
    <section
      aria-label="API para Widgets"
      className="nos-card flex flex-col gap-4 p-5"
    >
      <div className="flex items-start gap-3">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]">
          <KeyRound size={20} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="font-display m-0 text-[18px] font-semibold leading-tight tracking-[-0.01em] text-[var(--nos-ink-primary)]">
            API para Widgets (iOS)
          </h2>
          <p className="m-0 mt-1 text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
            Tokens somente leitura para consultar{' '}
            <code className="tabular-nums-nos text-[var(--nos-blue-text)]">
              GET /api/widget/summary
            </code>
            .
          </p>
        </div>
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

      {createdToken ? (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-[14px] border border-[rgba(52,211,153,0.40)] bg-[var(--nos-green-soft)] p-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="m-0 text-[14px] font-semibold text-[var(--nos-green-text)]">
                Token criado: {createdToken.token.label}
              </p>
              <p className="m-0 mt-1 text-[13px] text-[var(--nos-ink-primary)]">
                Copie este token agora — ele não será exibido novamente.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreatedToken(null)}
              aria-label="Fechar token gerado"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] text-[var(--nos-ink-primary)] hover:bg-[rgba(255,255,255,0.08)]"
            >
              <X size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>

          <code className="tabular-nums-nos block break-all rounded-[10px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3 py-2.5 text-[13px] text-[var(--nos-ink-primary)]">
            {createdToken.rawToken}
          </code>

          <p className="m-0 text-[12px] text-[var(--nos-ink-secondary)]">
            Header:{' '}
            <code className="text-[var(--nos-ink-primary)]">
              Authorization: Bearer {createdToken.rawToken.slice(0, 10)}...
            </code>
          </p>

          <div>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="nos-btn-secondary"
            >
              {copied ? (
                <>
                  <Check size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>Copiar token</span>
                </>
              )}
            </button>
          </div>
        </div>
      ) : null}

      <form
        onSubmit={(e) => void handleCreate(e)}
        className="flex flex-col gap-2.5 sm:flex-row sm:items-end"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <label
            htmlFor="widget-token-label"
            className="text-[13px] font-medium text-[var(--nos-ink-secondary)]"
          >
            Nome do token
          </label>
          <input
            id="widget-token-label"
            type="text"
            maxLength={80}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Ex: iPhone 17 Pro"
            className="nos-input"
          />
        </div>
        <button
          type="submit"
          disabled={creating}
          className="nos-btn-secondary shrink-0"
        >
          <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>{creating ? 'Gerando...' : 'Gerar token'}</span>
        </button>
      </form>

      {loadError ? (
        <div className="flex flex-col gap-2.5">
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
            <span>{loadError}</span>
          </div>
          <div>
            <button
              type="button"
              onClick={() => void loadTokens()}
              className="nos-btn-secondary"
            >
              Tentar novamente
            </button>
          </div>
        </div>
      ) : loading ? (
        <p
          role="status"
          className="m-0 text-[13px] text-[var(--nos-ink-secondary)]"
        >
          Carregando tokens...
        </p>
      ) : tokens.length === 0 ? (
        <p className="m-0 text-[13px] text-[var(--nos-ink-secondary)]">
          Nenhum token ativo no momento.
        </p>
      ) : (
        <ul className="m-0 list-none divide-y divide-[var(--nos-border-subtle)] overflow-hidden rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-0">
          {tokens.map((token) => {
            const isConfirming = confirmRevokeId === token.id;
            const isBusy = revokingId === token.id;
            return (
              <li
                key={token.id}
                className="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="m-0 truncate text-[14px] font-medium text-[var(--nos-ink-primary)]">
                    {token.label}
                  </p>
                  <p className="tabular-nums-nos m-0 mt-0.5 text-[12px] text-[var(--nos-ink-secondary)]">
                    Criado em {formatShortDate(token.createdAt)} ·{' '}
                    {token.lastUsedAt
                      ? `Último uso ${formatShortDate(token.lastUsedAt)}`
                      : 'Ainda não usado'}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {isConfirming ? (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRevoke(token.id)}
                        className="nos-btn-secondary border-[rgba(250,250,252,0.32)] px-3 text-[13px]"
                      >
                        {isBusy ? 'Revogando...' : 'Confirmar'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmRevokeId(null)}
                        className="inline-flex min-h-[44px] items-center rounded-[12px] px-2.5 text-[13px] font-medium text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]"
                      >
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmRevokeId(token.id)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] px-3 text-[13px] font-medium text-[var(--nos-ink-primary)] hover:border-[rgba(255,255,255,0.22)]"
                    >
                      <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                      <span>Revogar</span>
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
