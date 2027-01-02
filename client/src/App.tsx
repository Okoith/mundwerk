import { useEffect, useRef, useState } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { Navigation } from './components/Navigation.tsx';
import { ToastProvider } from './components/Toast.tsx';
import { AccountPage } from './pages/AccountPage.tsx';
import { ClaudePage } from './pages/ClaudePage.tsx';
import { EditRecipePage, NewRecipePage } from './pages/EditorPages.tsx';
import { CookingBar } from './components/CookingBar.tsx';
import { openCooking } from './cooking/store.ts';
import { CookingPage } from './pages/CookingPage.tsx';
import { CategoriesPage } from './pages/CategoriesPage.tsx';
import { AdminPage } from './pages/AdminPage.tsx';
import { DraftPage } from './pages/DraftPage.tsx';
import { FavoritesPage } from './pages/FavoritesPage.tsx';
import { FirstPasswordPage } from './pages/FirstPasswordPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { InstallPage } from './pages/InstallPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { NotificationsPage } from './pages/NotificationsPage.tsx';
import { NewsPage } from './pages/NewsPage.tsx';
import { NewUserPage } from './pages/NewUserPage.tsx';
import { OfflinePage } from './pages/OfflinePage.tsx';
import { PasswordPage } from './pages/PasswordPage.tsx';
import { PhotographPage } from './pages/PhotographPage.tsx';
import { PicturesPage } from './pages/PicturesPage.tsx';
import { PlaceholderPage } from './pages/PlaceholderPage.tsx';
import { RecordPage } from './pages/RecordPage.tsx';
import { RecipePage } from './pages/RecipePage.tsx';
import { SearchPage } from './pages/SearchPage.tsx';
import { ShoppingPage } from './pages/ShoppingPage.tsx';
import { SharingPage } from './pages/SharingPage.tsx';
import { SpeechPage } from './pages/SpeechPage.tsx';
import { TrashPage } from './pages/TrashPage.tsx';
import { UsagePage } from './pages/UsagePage.tsx';
import { UserPage } from './pages/UserPage.tsx';
import { UsersPage } from './pages/UsersPage.tsx';
import { scrollToTop, usePageMemory } from './history.ts';
import { openNews } from './news.ts';
import { openPush } from './push/device.ts';
import { useOpenedNotification } from './push/useOpenedNotification.ts';
import { useSessionState } from './session.tsx';
import { useKeyboardSpace } from './keyboard.ts';
import { useSynchronisation } from './shopping/useSynchronisation.ts';
import { forgetLists } from './useLoad.ts';

export function App() {
  const { state } = useSessionState();
  // The address stays as it is, so after the login everyone is back where they were.
  switch (state.status) {
    case 'loading':
      return <p className="appear-late p-8 text-center text-braun-leise">Einen Moment …</p>;
    case 'offline':
      if (!state.session) return <OfflinePage />;
      // The same place and key as below, so that the page stays when the network is back.
      return <Pages key={state.session.id} userId={state.session.id} isAdmin={state.session.isAdmin} isOffline />;
    case 'anonymous':
      return <LoginPage />;
    case 'known':
      return state.session.mustChangePassword ? (
        <FirstPasswordPage />
      ) : (
        // The key throws away everything on screen when another person logs in.
        <Pages key={state.session.id} userId={state.session.id} isAdmin={state.session.isAdmin} />
      );
  }
}

function Pages({ userId, isAdmin, isOffline = false }: { userId: string; isAdmin: boolean; isOffline?: boolean }) {
  const { pathname } = useLocation();
  useSynchronisation(userId);
  const shell = useKeyboardSpace();
  const main = useRef<HTMLElement>(null);
  usePageMemory(main);
  // Before the first list is shown to another person.
  useState(forgetLists);
  useState(() => openCooking(userId));
  useState(() => openNews(userId));
  useOpenedNotification();
  useEffect(() => {
    if (!isOffline) void openPush();
  }, [isOffline]);
  const isCooking = /^\/rezepte\/[^/]+\/kochen$/.test(pathname);
  // Recording and editor fill the screen and have their own buttons at the bottom.
  const editing = /^\/(neu(\/(schreiben|fotos))?|entwurf\/[^/]+|rezepte\/[^/]+\/bearbeiten)$/.test(pathname);
  if (isOffline && pathname !== '/einkauf' && !isCooking) return <OfflinePage hasList />;
  return (
    <ToastProvider>
      <div ref={shell} className="[container-type:size] relative flex h-dvh flex-col">
        {isCooking ? (
          <Routes>
            <Route path="/rezepte/:id/kochen" element={<CookingPage />} />
          </Routes>
        ) : editing ? (
          <>
            <Routes>
              <Route path="/neu" element={<RecordPage />} />
              <Route path="/neu/schreiben" element={<NewRecipePage />} />
              <Route path="/neu/fotos" element={<PhotographPage />} />
              <Route path="/entwurf/:id" element={<DraftPage />} />
              <Route path="/rezepte/:id/bearbeiten" element={<EditRecipePage />} />
            </Routes>
            <CookingBar onlyRinging />
          </>
        ) : (
          <>
            {/* The key gives every page its own scroll position, see history.ts. */}
            <main ref={main} key={pathname} className="relative min-h-0 flex-1 overflow-y-auto">
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/suche" element={<SearchPage />} />
                <Route path="/einkauf" element={<ShoppingPage />} />
                <Route path="/einkauf/gemeinsam" element={<SharingPage />} />
                <Route path="/gemerkt" element={<FavoritesPage />} />
                <Route path="/rezepte/:id" element={<RecipePage />} />
                <Route path="/konto" element={<AccountPage />} />
                <Route path="/konto/passwort" element={<PasswordPage />} />
                <Route path="/konto/installieren" element={<InstallPage />} />
                <Route path="/konto/neu" element={<NewsPage />} />
                <Route path="/konto/mitteilungen" element={<NotificationsPage />} />
                <Route path="/konto/claude" element={<ClaudePage />} />
                {/* Only tidies up the menu. The server checks the rights. */}
                {isAdmin && (
                  <>
                    <Route path="/verwaltung" element={<AdminPage />} />
                    <Route path="/verwaltung/spracherkennung" element={<SpeechPage />} />
                    <Route path="/verwaltung/bilder" element={<PicturesPage />} />
                    <Route path="/verwaltung/ki-verbrauch" element={<UsagePage />} />
                    <Route path="/verwaltung/kategorien" element={<CategoriesPage />} />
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
            <CookingBar />
            <Navigation onTop={() => scrollToTop(main.current)} />
          </>
        )}
      </div>
    </ToastProvider>
  );
}
