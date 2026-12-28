import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { BrandMark } from './components/BrandMark';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RealtimeProvider } from './context/RealtimeContext';
import { AgendaPage } from './pages/AgendaPage';
import { AvatarStudioPage } from './pages/AvatarStudioPage';
import { ChatPage } from './pages/ChatPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { MapaPage } from './pages/MapaPage';
import { NosPage } from './pages/NosPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { HubPage } from './pages/PrivateShellPages';
import { PublicHomePage } from './pages/PublicHomePage';
import { SacPage } from './pages/SacPage';
import { ShowcaseSettingsPage } from './pages/ShowcaseSettingsPage';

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
            <Route path="nos" element={<NosPage />} />
            <Route path="chat" element={<ChatPage />} />
            <Route path="mapa" element={<MapaPage />} />
            <Route path="hub" element={<HubPage />} />
            <Route path="hub/agenda" element={<AgendaPage />} />
            <Route path="hub/avatares" element={<AvatarStudioPage />} />
            <Route path="hub/notificacoes" element={<NotificationsPage />} />
            <Route path="hub/sac" element={<SacPage />} />
            <Route path="hub/vitrine" element={<ShowcaseSettingsPage />} />
            <Route path="*" element={<Navigate to="/app" replace />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
