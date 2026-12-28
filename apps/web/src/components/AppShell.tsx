import {
  Heart,
  Home,
  LayoutGrid,
  MapPin,
  MessageCircle,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from './BrandMark';

interface NavItem {
  label: string;
  to: string;
  end?: boolean;
  icon: LucideIcon;
}

const NAV_ITEMS: readonly NavItem[] = [
  { label: 'Início', to: '/app', end: true, icon: Home },
  { label: 'Nós', to: '/app/nos', icon: Heart },
  { label: 'Chat', to: '/app/chat', icon: MessageCircle },
  { label: 'Mapa', to: '/app/mapa', icon: MapPin },
  { label: 'Hub', to: '/app/hub', icon: LayoutGrid },
];

export function AppShell({ children }: { children?: ReactNode }) {
  const { user } = useAuth();
  const initial = user?.displayName.slice(0, 1).toUpperCase() ?? 'N';

  return (
    <div className="min-h-[100dvh] bg-[var(--nos-canvas)] text-[var(--nos-ink-primary)] md:flex">
      <nav
        aria-label="Navegação principal"
        className="nav-glass fixed inset-x-0 bottom-0 z-40 border-t border-[var(--nos-border-subtle)] pt-1.5 pr-[max(8px,env(safe-area-inset-right))] pb-[max(12px,env(safe-area-inset-bottom))] pl-[max(8px,env(safe-area-inset-left))] md:sticky md:top-0 md:bottom-auto md:inset-x-auto md:flex md:h-[100dvh] md:w-[224px] md:shrink-0 md:flex-col md:justify-between md:border-t-0 md:border-r md:bg-[var(--nos-surface)] md:px-3 md:py-5 md:backdrop-blur-none"
      >
        <div className="hidden md:mb-6 md:flex md:items-center md:justify-between md:px-2">
          <BrandMark size={32} showWordmark />
        </div>

        <ul className="m-0 grid list-none grid-cols-5 items-stretch p-0 md:flex md:flex-1 md:flex-col md:gap-1.5">
          {NAV_ITEMS.map(({ label, to, end, icon: Icon }) => (
            <li key={to} className="flex">
              <NavLink
                to={to}
                end={end}
                className={({ isActive }) =>
                  [
                    'flex min-h-[48px] min-w-[44px] w-full flex-col items-center justify-center gap-1 rounded-[12px] px-1 py-1.5 text-[11px] font-medium leading-none tracking-[0.01em] transition-colors duration-150',
                    'md:flex-row md:justify-start md:gap-3 md:px-3 md:text-[14px]',
                    isActive
                      ? 'bg-[var(--nos-pink-soft)] text-[var(--nos-pink-text)]'
                      : 'text-[var(--nos-ink-secondary)] hover:bg-[var(--nos-elevated)] hover:text-[var(--nos-ink-primary)]',
                  ].join(' ')
                }
              >
                <Icon
                  size={20}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="shrink-0"
                />
                <span>{label}</span>
              </NavLink>
            </li>
          ))}
        </ul>

        {user ? (
          <div className="hidden md:mt-6 md:flex md:items-center md:gap-3 md:rounded-[14px] md:border md:border-[var(--nos-border-subtle)] md:bg-[var(--nos-canvas)] md:px-3 md:py-2.5">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--nos-pink-soft)] text-[13px] font-semibold text-[var(--nos-pink-text)]"
            >
              {initial}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-medium leading-tight text-[var(--nos-ink-primary)]">
                {user.displayName}
              </p>
              <p className="truncate text-[12px] leading-tight text-[var(--nos-ink-secondary)]">
                @{user.username}
              </p>
            </div>
          </div>
        ) : null}
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="nav-glass safe-top safe-x sticky top-0 z-30 flex items-center justify-between border-b border-[var(--nos-border-subtle)] pb-3 md:hidden">
          <BrandMark size={28} showWordmark />
          {user ? (
            <span className="inline-flex min-h-[32px] items-center gap-2 rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] px-3 py-1 text-[12px] font-medium text-[var(--nos-ink-secondary)]">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-[var(--nos-green)]"
              />
              {user.displayName}
            </span>
          ) : null}
        </header>

        <main className="mx-auto w-full max-w-[720px] flex-1 px-4 pt-5 pb-[calc(88px+max(12px,env(safe-area-inset-bottom)))] md:px-8 md:py-8 md:pb-10">
          {children ?? <Outlet />}
        </main>
      </div>
    </div>
  );
}
