import { APP_DOMAIN } from '@nos/shared';
import { CalendarDays, Camera, Clock, Heart, Lock } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BrandMark } from '../components/BrandMark';
import { useAuth } from '../context/AuthContext';

type ShowcaseTab = 'posts' | 'timeline';

const PUBLIC_COUNTERS = [
  { label: 'Dias juntos', value: '—', icon: Heart },
  { label: 'Posts públicos', value: '—', icon: Camera },
  { label: 'Capítulos', value: '—', icon: CalendarDays },
] as const;

export function PublicHomePage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<ShowcaseTab>('posts');

  return (
    <div className="min-h-[100dvh] bg-[var(--nos-canvas)] text-[var(--nos-ink-primary)]">
      <header className="nav-glass safe-top safe-x sticky top-0 z-30 border-b border-[var(--nos-border-subtle)] pb-3">
        <div className="mx-auto flex max-w-[720px] items-center justify-between gap-4">
          <BrandMark size={30} showWordmark />
          <Link
            to={user ? '/app' : '/login'}
            className="nos-btn-secondary px-4 text-[14px]"
          >
            {user ? 'Abrir app' : 'Entrar'}
          </Link>
        </div>
      </header>

      <main className="safe-x mx-auto flex max-w-[720px] flex-col gap-6 pt-6 pb-[max(40px,env(safe-area-inset-bottom))] md:pt-10">
        {/* Dedicated public couple cover — initials/names only, never private avatars */}
        <section
          aria-label="Capa pública do casal"
          className="relative overflow-hidden rounded-[22px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] px-6 py-10 sm:px-8 sm:py-12"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(255, 77, 148, 0.14) 0%, rgba(255, 77, 148, 0) 70%)',
            }}
          />

          <div className="relative flex flex-col gap-6">
            <div className="inline-flex w-fit items-center gap-2 rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3 py-1 text-[12px] font-medium text-[var(--nos-pink-text)]">
              <Heart size={13} strokeWidth={2} aria-hidden="true" />
              <span>Vitrine pública</span>
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3 text-[13px] font-medium tracking-[0.06em] text-[var(--nos-ink-secondary)] uppercase">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] font-display text-[14px] font-semibold text-[var(--nos-ink-primary)]">
                  T
                </span>
                <span
                  aria-hidden="true"
                  className="font-display text-[18px] font-semibold text-[var(--nos-pink-text)]"
                >
                  +
                </span>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] font-display text-[14px] font-semibold text-[var(--nos-ink-primary)]">
                  N
                </span>
              </div>

              <h1 className="font-display m-0 text-[32px] font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--nos-ink-primary)] sm:text-[40px]">
                Thiago &amp; Nathaly
              </h1>
              <p className="m-0 max-w-[46ch] text-[16px] leading-[1.55] text-[var(--nos-ink-secondary)]">
                Nossa história, em capítulos calmos. Aqui ficam apenas os
                momentos públicos que escolhemos compartilhar.
              </p>
            </div>
          </div>
        </section>

        {/* Public counter slots (populated in Phase 1) */}
        <section
          aria-label="Contadores públicos"
          className="grid grid-cols-3 gap-3"
        >
          {PUBLIC_COUNTERS.map(({ label, value, icon: Icon }) => (
            <div
              key={label}
              className="nos-card flex flex-col justify-between gap-3 p-4"
            >
              <Icon
                size={18}
                strokeWidth={1.75}
                aria-hidden="true"
                className="text-[var(--nos-pink-text)]"
              />
              <div>
                <p className="font-display tabular-nums-nos m-0 text-[26px] font-bold leading-none tracking-[-0.03em] text-[var(--nos-ink-primary)] sm:text-[32px]">
                  {value}
                </p>
                <p className="m-0 mt-1.5 text-[12px] font-medium leading-[1.35] text-[var(--nos-ink-secondary)]">
                  {label}
                </p>
              </div>
            </div>
          ))}
        </section>

        {/* Switchable Posts / Linha do Tempo preview */}
        <section aria-label="Galeria pública" className="flex flex-col gap-4">
          <div
            role="tablist"
            aria-label="Visualização da vitrine"
            className="grid grid-cols-2 gap-1 rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'posts'}
              onClick={() => setActiveTab('posts')}
              className={[
                'min-h-[44px] rounded-[10px] px-4 text-[14px] font-medium transition-colors duration-150',
                activeTab === 'posts'
                  ? 'bg-[var(--nos-elevated)] text-[var(--nos-pink-text)]'
                  : 'text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
              ].join(' ')}
            >
              Posts
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'timeline'}
              onClick={() => setActiveTab('timeline')}
              className={[
                'min-h-[44px] rounded-[10px] px-4 text-[14px] font-medium transition-colors duration-150',
                activeTab === 'timeline'
                  ? 'bg-[var(--nos-elevated)] text-[var(--nos-pink-text)]'
                  : 'text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
              ].join(' ')}
            >
              Linha do Tempo
            </button>
          </div>

          <div
            role="tabpanel"
            className="nos-card flex flex-col items-start gap-3 p-6"
          >
            {activeTab === 'posts' ? (
              <>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]">
                  <Camera size={20} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <h2 className="font-display m-0 text-[18px] font-semibold tracking-[-0.01em] text-[var(--nos-ink-primary)]">
                  Nenhum post público ainda
                </h2>
                <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
                  Quando publicarmos o primeiro registro aberto, ele aparecerá
                  aqui com curtidas livres sem precisar de conta.
                </p>
              </>
            ) : (
              <>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]">
                  <Clock size={20} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <h2 className="font-display m-0 text-[18px] font-semibold tracking-[-0.01em] text-[var(--nos-ink-primary)]">
                  Linha do tempo em preparo
                </h2>
                <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
                  Nossos marcos públicos serão organizados em ordem cronológica
                  assim que o mural for inaugurado.
                </p>
              </>
            )}
          </div>
        </section>

        <footer className="mt-4 flex flex-col items-center justify-between gap-2 border-t border-[var(--nos-border-subtle)] pt-6 text-center text-[12px] text-[var(--nos-ink-secondary)] sm:flex-row sm:text-left">
          <span className="tabular-nums-nos">{APP_DOMAIN}</span>
          <span className="inline-flex items-center gap-1.5">
            <Lock size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Área privada exclusiva do casal</span>
          </span>
        </footer>
      </main>
    </div>
  );
}
