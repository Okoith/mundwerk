import type { ReactNode } from 'react';
import { Button } from '../components/Button.tsx';
import { CopyButton } from '../components/CopyButton.tsx';
import { AddIcon, MoreIcon, ShareIcon, SwitchIcon } from '../components/icons.tsx';
import { Page } from '../components/Page.tsx';
import { isApple, isInsideOtherApp, isInstalled, place, useInstall } from '../install.ts';

const Drawn = ({ children }: { children: ReactNode }) => (
  <span className="mx-0.5 inline-grid size-8 place-items-center rounded-lg bg-salbei align-middle text-oliv-dunkel">{children}</span>
);

function Steps({ children }: { children: ReactNode[] }) {
  return (
    <ol className="mb-5 flex flex-col gap-3">
      {children.map((step, index) => (
        <li key={index} className="flex gap-3.5 rounded-karte bg-creme p-4 shadow-karte">
          <span aria-hidden="true" className="grid size-8 flex-none place-items-center rounded-full bg-oliv font-extrabold text-creme">
            {index + 1}
          </span>
          <div className="min-w-0 flex-1 pt-0.5 leading-relaxed">{step}</div>
        </li>
      ))}
    </ol>
  );
}

const more = (
  <Drawn>
    <MoreIcon size={20} />
  </Drawn>
);
const share = (
  <Drawn>
    <ShareIcon size={20} />
  </Drawn>
);
const add = (
  <Drawn>
    <AddIcon size={20} />
  </Drawn>
);

// The names are those of Apple's guides for iOS and iPadOS 26 and 27, see SPEC.md. They
// differ between iPhone and iPad.
const iphone = [
  <>
    Tippe neben der Adresse auf {more} und dann auf {share} <b>„Teilen“</b>. In neueren Versionen heißt der erste Knopf „Seitenmenü“ und kann anders aussehen.
    Siehst du {share} schon in der Leiste, tippe gleich darauf.
  </>,
  <>
    Scrolle nach unten und tippe auf {add} <b>„Zu Home-Bildschirm hinzufügen“</b>. Fehlt der Punkt, tippe ganz unten auf „Aktionen bearbeiten“.
  </>,
];
const ipad = [
  <>
    Tippe oben neben der Adresse auf {share} <b>„Teilen“</b>. Siehst du es nicht, tippe zuerst auf {more}.
  </>,
  <>
    Tippe auf <b>„Mehr anzeigen“</b> und dann auf {add} <b>„Zum Home-Bildschirm“</b>.
  </>,
];
const apple = [
  <>
    Lass{' '}
    <Drawn>
      <SwitchIcon size={22} />
    </Drawn>{' '}
    <b>„Als Web-App öffnen“</b> an. Nur so gehen später auch Mitteilungen.
  </>,
  <>
    Tippe auf <b>„Hinzufügen“</b>. Danach liegt Mundwerk auf deinem Home-Bildschirm.
  </>,
];

const android = [
  <>
    Tippe neben der Adresse auf das Menü mit den drei Punkten.
  </>,
  <>
    Tippe auf <b>„Installieren und Verknüpfung erstellen“</b>, dann auf <b>„Installieren“</b>. In anderen Browsern heißt es zum Beispiel „App installieren“ oder „Zum
    Startbildschirm hinzufügen“.
  </>,
];

export function InstallPage() {
  const { install, isDone } = useInstall();
  return (
    <Page title="Zum Home-Bildschirm hinzufügen" back={{ to: '/konto', label: 'Mein Konto' }}>
      {isInstalled ? (
        <p>Mundwerk läuft hier schon als App.</p>
      ) : isDone ? (
        <p role="status">Mundwerk ist installiert. Öffne es ab jetzt über das Symbol auf deinem Startbildschirm.</p>
      ) : isInsideOtherApp ? (
        <InsideOtherApp />
      ) : (
        <>
          {install ? (
            <div className="mb-5">
              <p className="mb-3">Dein Browser fragt gleich noch einmal nach.</p>
              <Button onClick={install}>Installieren</Button>
            </div>
          ) : isApple ? (
            <Steps>{[...(place === 'ipad' ? ipad : iphone), ...apple]}</Steps>
          ) : place === 'android' ? (
            <Steps>{android}</Steps>
          ) : (
            <p className="mb-5">Such im Menü deines Browsers nach „App installieren“ oder „Zum Startbildschirm hinzufügen“. Nicht jeder Browser am Computer kann das.</p>
          )}
          <p className="text-braun-leise">
            {isApple ? 'In der App vom Home-Bildschirm meldest du dich einmal neu an.' : 'Kann sein, dass du dich in der installierten App einmal neu anmelden musst.'} Nimm denselben
            Namen und dasselbe Passwort wie hier.
          </p>
        </>
      )}
    </Page>
  );
}

function InsideOtherApp() {
  const { origin } = location;
  return (
    <>
      <p className="mb-3 font-bold">Öffne diese Seite in {isApple ? 'Safari' : 'Chrome'}.</p>
      <p className="mb-4">Gerade steckt Mundwerk in einer anderen App. Von hier aus lässt es sich nicht hinzufügen. Kopier die Adresse und füg sie dort ein.</p>
      <p className="mb-3 rounded-knopf bg-creme px-4 py-3 font-bold wrap-anywhere select-all">{origin}</p>
      <CopyButton text={origin} label="Adresse kopieren" fallback="Das Kopieren hat nicht geklappt. Halte die Adresse gedrückt und wähle „Kopieren“." />
    </>
  );
}
