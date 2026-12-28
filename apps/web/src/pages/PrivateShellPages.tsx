import type { PartnerAvatarProfile } from '@nos/shared';
import {
  AlertCircle,
  Bell,
  CalendarDays,
  ChevronRight,
  Gift,
  Globe,
  LogOut,
  Scale,
  Shuffle,
  Sparkles,
  Target,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FramedAvatar } from '../components/FramedAvatar';
import { WidgetTokensCard } from '../components/WidgetTokensCard';
import { useAuth } from '../context/AuthContext';
import { ApiError, apiFetch } from '../lib/api';

interface HubActionLink {
  title: string;
  description: string;
  to: string;
  icon: LucideIcon;
  tone: 'pink' | 'blue' | 'green';
}

const HUB_SETTINGS_LINKS: readonly HubActionLink[] = [
  {
    title: 'Notificações & Push',
    description: 'Web Push neste aparelho, atalhos rápidos e histórico de avisos.',
    to: '/app/hub/notificacoes',
    icon: Bell,
    tone: 'pink',
  },
  {
    title: 'Avatares & Molduras',
    description: 'Foto 1:1 com recorte, presets Neon Suave e molduras customizadas.',
    to: '/app/hub/avatares',
    icon: Sparkles,
    tone: 'pink',
  },
  {
    title: 'Capa e Vitrine Pública',
    description: 'Foto de capa dedicada, subtítulo e região da página aberta.',
    to: '/app/hub/vitrine',
    icon: Globe,
    tone: 'blue',
  },
];

const HUB_MODULES: readonly HubActionLink[] = [
  {
    title: 'Agenda & Disponibilidade',
    description: 'Calendário do casal e janelas livres via Google Calendar.',
    to: '/app/hub/agenda',
    icon: CalendarDays,
    tone: 'blue',
  },
  {
    title: 'SAC do Casal',
    description: 'Ouvidoria formal com protocolos numerados.',
    to: '/app/hub/sac',
    icon: Scale,
    tone: 'pink',
  },
  {
    title: 'Ideias & Roleta',
    description: 'Restaurantes, encontros e sorteio rápido.',
    to: '/app/nos?tab=ideias',
    icon: Shuffle,
    tone: 'blue',
  },
  {
    title: 'Presentes & Modo Secreto',
    description: 'Presentes sugeridos e ideias visíveis só para você.',
    to: '/app/nos?tab=ideias&sub=presentes',
    icon: Gift,
    tone: 'pink',
  },
  {
    title: 'Metas do Casal',
    description: 'Planos, viagens e conquistas acompanhadas juntos.',
    to: '/app/nos?tab=metas',
    icon: Target,
    tone: 'green',
  },
];

function toneClasses(tone: 'pink' | 'blue' | 'green'): string {
  if (tone === 'blue') {
    return 'bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]';
  }
  if (tone === 'green') {
    return 'bg-[var(--nos-green-soft)] text-[var(--nos-green-text)]';
  }
  return 'bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]';
}

export function HubPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [profile, setProfile] = useState<PartnerAvatarProfile | null>(null);

  useEffect(() => {
    let active = true;
    async function loadProfile() {
      if (!user) {
        return;
      }
      try {
        const res = await apiFetch<{ profiles: PartnerAvatarProfile[] }>(
          '/api/avatars/profiles',
        );
        if (!active) {
          return;
        }
        const mine = res.profiles.find((p) => p.username === user.username) ?? null;
        setProfile(mine);
      } catch {
        if (active) {
          setProfile(null);
        }
      }
    }
    void loadProfile();
    return () => {
      active = false;
    };
  }, [user]);

  async function handleLogout() {
    setLogoutError(null);
    setSigningOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setLogoutError(err.message);
      } else {
        setLogoutError('Não foi possível encerrar a sessão agora. Tente novamente.');
      }
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
          Hub
        </h1>
        <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
          Personalização, vitrine pública, módulos do casal e sessão atual.
        </p>
      </header>

      <section
        aria-label="Sessão atual"
        className="nos-card flex flex-col gap-4 p-5"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            <FramedAvatar
              displayName={user?.displayName ?? 'Nós'}
              avatarUrl={profile?.avatarUrl ?? null}
              frame={profile?.activeFrame ?? null}
              size={48}
            />
            <div>
              <p className="m-0 text-[16px] font-semibold leading-tight text-[var(--nos-ink-primary)]">
                {user?.displayName}
              </p>
              <p className="m-0 mt-1 text-[13px] leading-tight text-[var(--nos-ink-secondary)]">
                @{user?.username} ·{' '}
                <span className="text-[var(--nos-green-text)]">Sessão ativa</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            disabled={signingOut}
            className="nos-btn-secondary w-full sm:w-auto"
          >
            <LogOut size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>{signingOut ? 'Saindo...' : 'Sair'}</span>
          </button>
        </div>

        {logoutError ? (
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
            <span>{logoutError}</span>
          </div>
        ) : null}
      </section>

      <section
        aria-label="Personalização e vitrine"
        className="nos-card overflow-hidden"
      >
        <ul className="m-0 list-none divide-y divide-[var(--nos-border-subtle)] p-0">
          {HUB_SETTINGS_LINKS.map(({ title, description, to, icon: Icon, tone }) => (
            <li key={to}>
              <Link
                to={to}
                className="flex min-h-[68px] items-center gap-3.5 px-4 py-4 transition-colors hover:bg-[var(--nos-elevated)]"
              >
                <span
                  className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${toneClasses(tone)}`}
                >
                  <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-[15px] font-semibold leading-tight text-[var(--nos-ink-primary)]">
                    {title}
                  </p>
                  <p className="m-0 mt-1 text-[13px] leading-[1.4] text-[var(--nos-ink-secondary)]">
                    {description}
                  </p>
                </div>
                <ChevronRight
                  size={18}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="shrink-0 text-[var(--nos-ink-secondary)]"
                />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Módulos do casal" className="nos-card overflow-hidden">
        <ul className="m-0 list-none divide-y divide-[var(--nos-border-subtle)] p-0">
          {HUB_MODULES.map(({ title, description, to, icon: Icon, tone }) => (
            <li key={to}>
              <Link
                to={to}
                className="flex min-h-[68px] items-center gap-3.5 px-4 py-4 transition-colors hover:bg-[var(--nos-elevated)]"
              >
                <span
                  className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${toneClasses(tone)}`}
                >
                  <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-[15px] font-semibold leading-tight text-[var(--nos-ink-primary)]">
                    {title}
                  </p>
                  <p className="m-0 mt-1 text-[13px] leading-[1.4] text-[var(--nos-ink-secondary)]">
                    {description}
                  </p>
                </div>
                <ChevronRight
                  size={18}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="shrink-0 text-[var(--nos-ink-secondary)]"
                />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <WidgetTokensCard />
    </div>
  );
}
