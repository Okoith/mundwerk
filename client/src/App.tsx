import { Route, Routes, useLocation } from 'react-router';
import { Navigation } from './components/Navigation.tsx';
import { ToastProvider } from './components/Toast.tsx';
import { AccountPage } from './pages/AccountPage.tsx';
import { EditRecipePage, NewRecipePage } from './pages/EditorPages.tsx';
import { AdminPage } from './pages/AdminPage.tsx';
import { FirstPasswordPage } from './pages/FirstPasswordPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { NewUserPage } from './pages/NewUserPage.tsx';
import { OfflinePage } from './pages/OfflinePage.tsx';
import { PasswordPage } from './pages/PasswordPage.tsx';
import { PlaceholderPage } from './pages/PlaceholderPage.tsx';
import { RecipePage } from './pages/RecipePage.tsx';
import { TrashPage } from './pages/TrashPage.tsx';
import { UserPage } from './pages/UserPage.tsx';
import { UsersPage } from './pages/UsersPage.tsx';
import { useSessionState } from './session.tsx';
import { useKeyboardSpace } from './useKeyboardSpace.ts';

export function App() {
  const { state } = useSessionState();
  // The address stays as it is, so after the login everyone is back where they were.
  switch (state.status) {
    case 'loading':
      return <p className="appear-late p-8 text-center text-braun-leise">Einen Moment …</p>;
    case 'offline':
      return <OfflinePage />;
    case 'anonymous':
      return <LoginPage />;
    case 'known':
      return state.session.mustChangePassword ? (
        <FirstPasswordPage />
      ) : (
        // The key throws away everything on screen when another person logs in.
        <Pages key={state.session.id} isAdmin={state.session.isAdmin} />
      );
  }
}

function Pages({ isAdmin }: { isAdmin: boolean }) {
  const { pathname } = useLocation();
  const shell = useKeyboardSpace();
  // The editor has its own bar at the bottom.
  const editing = pathname === '/neu' || /^\/rezepte\/[^/]+\/bearbeiten$/.test(pathname);
  return (
    <ToastProvider>
      <div ref={shell} className="[container-type:size] relative flex h-dvh flex-col">
        {editing ? (
          <Routes>
            <Route path="/neu" element={<NewRecipePage />} />
            <Route path="/rezepte/:id/bearbeiten" element={<EditRecipePage />} />
          </Routes>
        ) : (
          <>
            {/* The key gives every page its own scroll position, starting at the top. */}
            <main key={pathname} className="relative min-h-0 flex-1 overflow-y-auto">
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route
                  path="/suche"
                  element={
                    <PlaceholderPage
                      title="Suche"
                      message="Hier gibt es noch nichts zu finden"
                      text="Bald suchst du hier nach Gerichten, Zutaten und Kategorien."
                    />
                  }
                />
                <Route
                  path="/einkauf"
                  element={
                    <PlaceholderPage
                      title="Einkaufsliste"
                      message="Deine Liste kommt noch"
                      text="Später sammelst du hier die Zutaten für deine Rezepte und hakst sie im Laden ab."
                    />
                  }
                />
                <Route
                  path="/gemerkt"
                  element={
                    <PlaceholderPage
                      title="Gemerkt"
                      message="Noch nichts gemerkt"
                      text="Bald findest du hier deine Lieblingsrezepte wieder."
                    />
                  }
                />
                <Route path="/rezepte/:id" element={<RecipePage />} />
                <Route path="/konto" element={<AccountPage />} />
                <Route path="/konto/passwort" element={<PasswordPage />} />
                {/* Only tidies up the menu. The server checks the rights. */}
                {isAdmin && (
                  <>
                    <Route path="/verwaltung" element={<AdminPage />} />
                    <Route path="/verwaltung/papierkorb" element={<TrashPage />} />
                    <Route path="/verwaltung/benutzer" element={<UsersPage />} />
                    <Route path="/verwaltung/benutzer/neu" element={<NewUserPage />} />
                    <Route path="/verwaltung/benutzer/:id" element={<UserPage />} />
                  </>
                )}
                <Route
                  path="*"
                  element={
                    <PlaceholderPage
                      title="Nichts gefunden"
                      message="Diese Seite gibt es nicht"
                      text="Tippe unten auf Start, dann geht es weiter."
                    />
                  }
                />
              </Routes>
            </main>
            <Navigation />
          </>
        )}
      </div>
    </ToastProvider>
  );
}
