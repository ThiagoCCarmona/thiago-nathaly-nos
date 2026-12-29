import { Suspense, lazy, type ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { BrandMark } from './components/BrandMark';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RealtimeProvider } from './context/RealtimeContext';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { HubPage } from './pages/PrivateShellPages';
import { PublicHomePage } from './pages/PublicHomePage';

const AgendaPage = lazy(() =>
  import('./pages/AgendaPage').then((m) => ({ default: m.AgendaPage })),
);
const AvatarStudioPage = lazy(() =>
  import('./pages/AvatarStudioPage').then((m) => ({
    default: m.AvatarStudioPage,
  })),
);
const ChatPage = lazy(() =>
  import('./pages/ChatPage').then((m) => ({ default: m.ChatPage })),
);
const MapaPage = lazy(() =>
  import('./pages/MapaPage').then((m) => ({ default: m.MapaPage })),
);
const NosPage = lazy(() =>
  import('./pages/NosPage').then((m) => ({ default: m.NosPage })),
);
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  })),
);
const SacPage = lazy(() =>
  import('./pages/SacPage').then((m) => ({ default: m.SacPage })),
);
const ShowcaseSettingsPage = lazy(() =>
  import('./pages/ShowcaseSettingsPage').then((m) => ({
    default: m.ShowcaseSettingsPage,
  })),
);

function RouteLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[50dvh] flex-col items-center justify-center gap-3 bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)]"
    >
      <BrandMark size={36} />
      <span className="text-[14px]">Carregando...</span>
    </div>
  );
}

function lazyRoute(element: ReactNode) {
  return <Suspense fallback={<RouteLoadingFallback />}>{element}</Suspense>;
}

function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-[var(--nos-canvas)] text-[var(--nos-ink-secondary)]"
      >
        <BrandMark size={40} />
        <span className="text-[14px]">Carregando sessão...</span>
      </div>
    );
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        state={{ from: `${location.pathname}${location.search}` }}
        replace
      />
    );
  }

  return (
    <RealtimeProvider>
      <Outlet />
    </RealtimeProvider>
  );
}

export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/" element={<PublicHomePage />} />
        <Route path="/login" element={<LoginPage />} />

        <Route element={<RequireAuth />}>
          <Route path="/app" element={<AppShell />}>
            <Route index element={<HomePage />} />
            <Route path="nos" element={lazyRoute(<NosPage />)} />
            <Route path="chat" element={lazyRoute(<ChatPage />)} />
            <Route path="mapa" element={lazyRoute(<MapaPage />)} />
            <Route path="hub" element={<HubPage />} />
            <Route path="hub/agenda" element={lazyRoute(<AgendaPage />)} />
            <Route
              path="hub/avatares"
              element={lazyRoute(<AvatarStudioPage />)}
            />
            <Route
              path="hub/notificacoes"
              element={lazyRoute(<NotificationsPage />)}
            />
            <Route path="hub/sac" element={lazyRoute(<SacPage />)} />
            <Route
              path="hub/vitrine"
              element={lazyRoute(<ShowcaseSettingsPage />)}
            />
            <Route path="*" element={<Navigate to="/app" replace />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
