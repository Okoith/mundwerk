import { Route, Routes, useLocation } from 'react-router';
import { Navigation } from './components/Navigation.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { PlaceholderPage } from './pages/PlaceholderPage.tsx';

export function App() {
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
