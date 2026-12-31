import { LinkCard } from '../components/LinkCard.tsx';
import { Page } from '../components/Page.tsx';

export function AdminPage() {
  return (
    <Page title="Verwaltung" back={{ to: '/konto', label: 'Mein Konto' }}>
      <div className="flex flex-col gap-3">
        <LinkCard to="/verwaltung/benutzer" title="Benutzer">
          Konten anlegen, sperren und Startpasswörter vergeben
        </LinkCard>
        <LinkCard to="/verwaltung/spracherkennung" title="Spracherkennung">
          Wer beim Erzählen zuhört, und ob es läuft
        </LinkCard>
        <LinkCard to="/verwaltung/bilder" title="Bilder">
          Ob Rezepte ohne Foto ein gemaltes Bild bekommen
        </LinkCard>
        <LinkCard to="/verwaltung/ki-verbrauch" title="KI-Verbrauch">
          Was Aufräumen und Malen kosten, und die Obergrenzen
        </LinkCard>
        <LinkCard to="/verwaltung/kategorien" title="Kategorien">
          Umbenennen, zusammenlegen und entfernen
        </LinkCard>
        <LinkCard to="/verwaltung/papierkorb" title="Papierkorb">
          Gelöschte Rezepte zurückholen
        </LinkCard>
      </div>
    </Page>
  );
}
