import { AlertCircle, ArrowLeft, Eye, EyeOff, Lock } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';

interface LocationState {
  from?: string;
}

function getSafeRedirectPath(state: unknown): string {
  if (
    state &&
    typeof state === 'object' &&
    'from' in state &&
    typeof (state as LocationState).from === 'string'
  ) {
    const candidate = (state as LocationState).from ?? '';
    if (candidate.startsWith('/app') && !candidate.startsWith('//')) {
      return candidate;
    }
  }
  return '/app';
}

export function LoginPage() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!loading && user) {
    return <Navigate to={getSafeRedirectPath(location.state)} replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedUser = username.trim().toLowerCase();
    if (!trimmedUser || password.length === 0) {
      setError('Preencha usuário e senha');
      return;
    }

    setSubmitting(true);
    try {
      await login({ username: trimmedUser, password });
      navigate(getSafeRedirectPath(location.state), { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Não foi possível conectar ao servidor. Tente novamente.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="safe-x flex min-h-[100dvh] flex-col bg-[var(--nos-canvas)] text-[var(--nos-ink-primary)]">
      <div className="safe-top mx-auto w-full max-w-[400px] pb-4">
        <Link
          to="/"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] px-1 text-[14px] font-medium text-[var(--nos-ink-secondary)] transition-colors hover:text-[var(--nos-ink-primary)]"
        >
          <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>Voltar para a vitrine</span>
        </Link>
      </div>

      <main className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center pb-[max(40px,env(safe-area-inset-bottom))]">
        <section className="nos-card flex flex-col gap-6 p-6 sm:p-8">
          <div className="flex flex-col gap-3">
            <BrandMark size={40} />
            <div>
              <h1 className="font-display m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
                Entrar
              </h1>
              <p className="m-0 mt-1.5 text-[14px] leading-[1.45] text-[var(--nos-ink-secondary)]">
                Acesso privado de Thiago e Nathaly.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="username"
                className="text-[14px] font-medium text-[var(--nos-ink-primary)]"
              >
                Usuário
              </label>
              <input
                id="username"
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="thiago ou nathaly"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                disabled={submitting}
                className="nos-input"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="password"
                className="text-[14px] font-medium text-[var(--nos-ink-primary)]"
              >
                Senha
              </label>
              <div className="relative flex items-center">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={submitting}
                  className="nos-input pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  aria-pressed={showPassword}
                  className="absolute right-1 inline-flex h-[44px] w-[44px] items-center justify-center rounded-[10px] text-[var(--nos-ink-secondary)] transition-colors hover:text-[var(--nos-ink-primary)]"
                >
                  {showPassword ? (
                    <EyeOff size={18} strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Eye size={18} strokeWidth={1.75} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-3 text-[14px] leading-[1.4] text-[var(--nos-ink-primary)]"
              >
                <AlertCircle
                  size={18}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
                />
                <span>{error}</span>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="nos-btn-primary mt-1 min-h-[48px] w-full"
            >
              {submitting ? 'Entrando...' : 'Entrar'}
            </button>
          </form>

          <p className="m-0 flex items-start gap-2 border-t border-[var(--nos-border-subtle)] pt-4 text-[12px] leading-[1.45] text-[var(--nos-ink-secondary)]">
            <Lock
              size={14}
              strokeWidth={1.75}
              aria-hidden="true"
              className="mt-0.5 shrink-0"
            />
            <span>
              Acesso fechado do casal. A redefinição de senha é feita
              exclusivamente no servidor.
            </span>
          </p>
        </section>
      </main>
    </div>
  );
}
