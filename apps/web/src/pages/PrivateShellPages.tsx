import {
  AlertCircle,
  Bell,
  CalendarDays,
  ChevronRight,
  Gift,
  Heart,
  Image,
  LogOut,
  MapPin,
  MessageCircle,
  Scale,
  Shuffle,
  Target,
  UserCheck,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';

interface QuickLinkRow {
  label: string;
  description: string;
  to: string;
  icon: LucideIcon;
  tone: 'pink' | 'blue' | 'green';
}

const HOME_LINKS: readonly QuickLinkRow[] = [
  {
    label: 'Nós',
    description: 'Feed privado, linha do tempo e avatares com moldura',
    to: '/app/nos',
    icon: Heart,
    tone: 'pink',
  },
  {
    label: 'Chat',
    description: 'Conversa direta 1:1 e galeria de mídia',
    to: '/app/chat',
    icon: MessageCircle,
    tone: 'pink',
  },
  {
    label: 'Mapa',
    description: 'Presença ao vivo via OwnTracks e lugares salvos',
    to: '/app/mapa',
    icon: MapPin,
    tone: 'blue',
  },
  {
    label: 'Hub',
    description: 'Agenda, ideias, metas, desejos e SAC do Casal',
    to: '/app/hub',
    icon: Target,
    tone: 'green',
  },
];

const HUB_MODULES = [
  {
    title: 'Ideias & Roleta',
    description: 'Restaurantes, encontros e sorteio rápido.',
    icon: Shuffle,
    tone: 'blue' as const,
  },
  {
    title: 'Agenda & Disponibilidade',
    description: 'Calendário do casal e janelas livres via Google Calendar.',
    icon: CalendarDays,
    tone: 'blue' as const,
  },
  {
    title: 'Metas do Casal',
    description: 'Planos, viagens e conquistas acompanhadas juntos.',
    icon: Target,
    tone: 'green' as const,
  },
  {
    title: 'Desejos & Modo Secreto',
    description: 'Presentes sugeridos e ideias visíveis só para você.',
    icon: Gift,
    tone: 'pink' as const,
  },
  {
    title: 'SAC do Casal',
    description: 'Ouvidoria formal com protocolos numerados.',
    icon: Scale,
    tone: 'pink' as const,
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

export function HomePage() {
  const { user } = useAuth();

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1.5">
        <p className="m-0 text-[12px] font-medium tracking-[0.04em] text-[var(--nos-pink-text)] uppercase">
          Espaço privado
        </p>
        <h1 className="font-display m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
          Olá, {user?.displayName ?? 'você'}
        </h1>
        <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
          Base do app pronta e autenticada. Os módulos diários entram nas
          próximas fases.
        </p>
      </header>

      <section className="nos-card flex items-start gap-4 p-5">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]">
          <Bell size={20} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="font-display m-0 text-[16px] font-semibold text-[var(--nos-ink-primary)]">
            Notificações e atalhos rápidos
          </h2>
          <p className="m-0 mt-1 text-[14px] leading-[1.45] text-[var(--nos-ink-secondary)]">
            O envio direto via Web Push (iPhone e Android) e os contadores do
            casal serão ativados na próxima etapa.
          </p>
        </div>
      </section>

      <section aria-label="Atalhos do app" className="nos-card overflow-hidden">
        <ul className="m-0 list-none divide-y divide-[var(--nos-border-subtle)] p-0">
          {HOME_LINKS.map(({ label, description, to, icon: Icon, tone }) => (
            <li key={to}>
              <Link
                to={to}
                className="flex min-h-[64px] items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-[var(--nos-elevated)]"
              >
                <span
                  className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${toneClasses(tone)}`}
                >
                  <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-[15px] font-medium leading-tight text-[var(--nos-ink-primary)]">
                    {label}
                  </p>
                  <p className="m-0 mt-1 truncate text-[13px] leading-tight text-[var(--nos-ink-secondary)]">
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
    </div>
  );
}

export function NosPage() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
          Nós
        </h1>
        <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
          Feed privado, linha do tempo do casal e estúdio de molduras.
        </p>
      </header>

      <section className="nos-card flex flex-col items-start gap-3 p-6">
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]">
          <Image size={20} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <h2 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
          Mural em preparação
        </h2>
        <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
          Aqui você poderá publicar fotos com remoção automática de metadados
          EXIF/GPS, escolher o que vai para a vitrine pública e personalizar seu
          avatar.
        </p>
      </section>
    </div>
  );
}

export function ChatPage() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
          Chat
        </h1>
        <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
          Conversa direta em tempo real e galeria compartilhada.
        </p>
      </header>

      <section className="nos-card flex flex-col items-start gap-3 p-6">
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]">
          <MessageCircle size={20} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <h2 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
          Canal direto aguardando ativação
        </h2>
        <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
          O histórico de mensagens 1:1 via WebSocket, envio de imagens e avisos
          push com link direto serão habilitados nas próximas entregas.
        </p>
      </section>
    </div>
  );
}

export function MapaPage() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1.5">
        <h1 className="font-display m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
          Mapa
        </h1>
        <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
          Presença ao vivo via OwnTracks, lugares salvos e histórico de 7 dias.
        </p>
      </header>

      <section className="nos-card flex flex-col items-start gap-3 p-6">
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--nos-blue-soft)] text-[var(--nos-blue-text)]">
          <MapPin size={20} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <h2 className="font-display m-0 text-[18px] font-semibold text-[var(--nos-ink-primary)]">
          Integração OwnTracks pronta para conectar
        </h2>
        <p className="m-0 text-[14px] leading-[1.5] text-[var(--nos-ink-secondary)]">
          Suporte planejado para até 20 regiões nativas (CoreLocation no iPhone e
          geofencing no Galaxy), com filtro de deriva GPS para avisos limpos de
          chegada e saída.
        </p>
        <span className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-[var(--nos-green-soft)] px-3 py-1 text-[12px] font-medium text-[var(--nos-green-text)]">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-[var(--nos-green)]"
          />
          Status de presença reservado
        </span>
      </section>
    </div>
  );
}

export function HubPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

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
          Módulos do casal e gerenciamento da sessão atual.
        </p>
      </header>

      <section
        aria-label="Sessão atual"
        className="nos-card flex flex-col gap-4 p-5"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--nos-green-soft)] text-[var(--nos-green-text)]">
              <UserCheck size={20} strokeWidth={1.75} aria-hidden="true" />
            </span>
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

      <section aria-label="Módulos planejados" className="nos-card overflow-hidden">
        <ul className="m-0 list-none divide-y divide-[var(--nos-border-subtle)] p-0">
          {HUB_MODULES.map(({ title, description, icon: Icon, tone }) => (
            <li
              key={title}
              className="flex items-center gap-3.5 px-4 py-4"
            >
              <span
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${toneClasses(tone)}`}
              >
                <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[15px] font-medium leading-tight text-[var(--nos-ink-primary)]">
                  {title}
                </p>
                <p className="m-0 mt-1 text-[13px] leading-[1.4] text-[var(--nos-ink-secondary)]">
                  {description}
                </p>
              </div>
              <span className="shrink-0 rounded-full border border-[var(--nos-border-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--nos-ink-secondary)]">
                Em breve
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
