import { Route, Routes, useLocation } from 'react-router';
import { Navigation } from './components/Navigation.tsx';
import { AccountPage } from './pages/AccountPage.tsx';
import { AdminPage } from './pages/AdminPage.tsx';
import { FirstPasswordPage } from './pages/FirstPasswordPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { NewUserPage } from './pages/NewUserPage.tsx';
import { OfflinePage } from './pages/OfflinePage.tsx';
import { PasswordPage } from './pages/PasswordPage.tsx';
import { PlaceholderPage } from './pages/PlaceholderPage.tsx';
import { UserPage } from './pages/UserPage.tsx';
import { UsersPage } from './pages/UsersPage.tsx';
import { useSessionState } from './session.tsx';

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
      return state.session.mustChangePassword ? <FirstPasswordPage /> : <Pages isAdmin={state.session.isAdmin} />;
  }
}

function Pages({ isAdmin }: { isAdmin: boolean }) {
  const { pathname } = useLocation();
  return (
    <div className="flex h-dvh flex-col">
      {/* The key gives every page its own scroll position, starting at the top. */}
      <main key={pathname} className="min-h-0 flex-1 overflow-y-auto">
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
          <Route
            path="/neu"
            element={
              <PlaceholderPage
                title="Neues Rezept"
                message="Bald darfst du erzählen"
                text="Du sprichst dein Rezept einfach ein und Mundwerk schreibt es auf."
              />
            }
          />
          <Route path="/konto" element={<AccountPage />} />
          <Route path="/konto/passwort" element={<PasswordPage />} />
          {/* Only tidies up the menu. The server checks the rights. */}
          {isAdmin && (
            <>
              <Route path="/verwaltung" element={<AdminPage />} />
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
    </div>
  );
}
