import { useLocation } from 'react-router';
import { LinkCard } from '../components/LinkCard.tsx';
import { LogoutButton } from '../components/LogoutButton.tsx';
import { Page } from '../components/Page.tsx';
import { isInstalled } from '../install.ts';
import { hasNews } from '../news.ts';
import { ability } from '../push/device.ts';
import { useSession } from '../session.tsx';
import { VersionInfo } from '../components/Update.tsx';

export function AccountPage() {
  const { id, name, isAdmin } = useSession();
  const passwordChanged = (useLocation().state as { passwordChanged?: boolean } | null)?.passwordChanged;
  return (
    <Page title="Mein Konto" back={{ to: '/', label: 'Start' }}>
      <p className="mb-4 wrap-anywhere">
        Angemeldet als <strong>{name}</strong>
      </p>
      {passwordChanged && (
        <p role="status" className="mb-4 rounded-knopf bg-salbei px-4 py-3 text-oliv-dunkel">
          Dein neues Passwort gilt ab jetzt. Auf anderen Geräten meldest du dich damit neu an.
        </p>
      )}
      <div className="mb-6 flex flex-col gap-3">
        <LinkCard to="/konto/passwort" title="Passwort ändern" />
        {/* On an iPhone it only works from the home screen, so the way leads there first. */}
        <LinkCard to={ability() === 'install' ? '/konto/installieren' : '/konto/mitteilungen'} title="Mitteilungen">
          {ability() === 'install' ? 'Geht, sobald Mundwerk auf dem Home-Bildschirm liegt' : 'Wenn ein Timer abläuft, ein neues Rezept da ist oder jemand eure Einkaufsliste ergänzt'}
        </LinkCard>
        <LinkCard to="/konto/claude" title="Mit Claude verbinden">
          Rezepte im Chat suchen und aufschreiben
        </LinkCard>
        {!isInstalled && (
          <LinkCard to="/konto/installieren" title="Zum Home-Bildschirm hinzufügen">
            Mundwerk wie eine App öffnen
          </LinkCard>
        )}
        <LinkCard to="/konto/neu" title="Neu in Mundwerk" hasNews={hasNews(id)} />
        {isAdmin && (
          <LinkCard to="/verwaltung" title="Verwaltung">
            Nur für Admins
          </LinkCard>
        )}
      </div>
      <LogoutButton />
      <VersionInfo />
    </Page>
  );
}
