import { useEffect, useState } from 'react';
import type { PushWishes } from '../../../shared/push.ts';
import { ApiError, request } from '../api.ts';
import { Button, ButtonLink } from '../components/Button.tsx';
import { FormError } from '../components/fields.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { OptionCard } from '../components/OptionCard.tsx';
import { Page } from '../components/Page.tsx';
import { isInstalled, place } from '../install.ts';
import { ability, changePush, forgetPush, loadPush, usePushWishes } from '../push/device.ts';
import { useAction } from '../useAction.ts';

export function NotificationsPage() {
  const can = ability();
  return (
    <Page title="Mitteilungen" back={{ to: '/konto', label: 'Mein Konto' }}>
      {can === 'install' ? (
        <>
          <p className="mb-4">Auf iPhone und iPad gehen Mitteilungen erst, wenn Mundwerk auf dem Home-Bildschirm liegt und du es von dort öffnest.</p>
          <ButtonLink to="/konto/installieren">So geht es</ButtonLink>
        </>
      ) : can === 'no' ? (
        <p>Dieser Browser kann keine Mitteilungen anzeigen. Öffne Mundwerk in Chrome, Firefox, Edge oder Safari.</p>
      ) : (
        <Choices />
      )}
    </Page>
  );
}

/** Where the permission is, once someone has refused it. The app cannot ask a second time. */
function Denied() {
  return (
    <div role="status" className="mb-5 rounded-karte bg-kuerbis-hell p-4 text-espresso">
      <p className="mb-1 font-extrabold">Mitteilungen sind für Mundwerk ausgeschaltet.</p>
      <p>
        {place === 'iphone' || place === 'ipad'
          ? 'Öffne die App „Einstellungen“, tippe auf „Mitteilungen“ und dann auf Mundwerk. Schalte dort „Mitteilungen erlauben“ ein.'
          : place === 'android' && isInstalled
            ? 'Halte das Symbol von Mundwerk auf dem Startbildschirm gedrückt und öffne die App-Info. Erlaube dort die Benachrichtigungen.'
            : place === 'android'
              ? 'Tippe in Chrome auf das Menü mit den drei Punkten, dann auf „Website-Einstellungen“ und „Berechtigungen“. Erlaube dort die Benachrichtigungen.'
              : 'Klick neben der Adresse auf das Symbol für die Einstellungen der Website und erlaube dort die Benachrichtigungen.'}{' '}
        Komm danach hierher zurück.
      </p>
    </div>
  );
}

function Choices() {
  const wishes = usePushWishes();
  const [loadError, setLoadError] = useState('');
  const [note, setNote] = useState('');
  const { busy, error, run } = useAction();
  // Coming back from the settings of the phone the permission may be a different one.
  const [, look] = useState(0);
  const isDenied = ability() === 'denied';

  async function load() {
    setLoadError('');
    try {
      await loadPush();
    } catch (reason) {
      setLoadError((reason as Error).message);
    }
  }
  useEffect(() => {
    void load();
    const again = () => look((count) => count + 1);
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, []);

  if (wishes === undefined) return <LoadState error={loadError} onRetry={() => void load()} />;
  const now: PushWishes = wishes ?? { timers: false, recipes: false, shopping: false };
  const change = (part: Partial<PushWishes>) => {
    setNote('');
    return run(() => changePush({ ...now, ...part }));
  };
  const test = () => {
    setNote('');
    return run(async () => {
      try {
        await request('POST', '/push/test');
      } catch (reason) {
        if (reason instanceof ApiError && reason.code === 'no_device') forgetPush();
        throw reason;
      }
      setNote('Die Probe ist unterwegs. Sie sollte gleich erscheinen.');
    });
  };

  return (
    <>
      {isDenied && <Denied />}
      <p className="mb-4">Mundwerk meldet sich auf diesem Gerät, auch wenn es gesperrt ist.</p>
      <div role="group" aria-label="Mitteilungen auf diesem Gerät" className="mb-4 flex flex-col gap-3">
        <OptionCard type="checkbox" title="Timer abgelaufen" checked={now.timers} disabled={busy || isDenied} onChange={() => change({ timers: !now.timers })}>
          Wenn eine Zeit aus dem Kochmodus um ist und Mundwerk gerade nicht zu sehen ist.
        </OptionCard>
        <OptionCard type="checkbox" title="Neues Rezept in der Familie" checked={now.recipes} disabled={busy || isDenied} onChange={() => change({ recipes: !now.recipes })}>
          Zehn Minuten nachdem jemand anders eins gespeichert hat. Nachts wartet die Mitteilung bis 8 Uhr.
        </OptionCard>
        <OptionCard type="checkbox" title="Gemeinsame Einkaufsliste" checked={now.shopping} disabled={busy || isDenied} onChange={() => change({ shopping: !now.shopping })}>
          Wenn dich jemand einlädt oder etwas auf eure Liste schreibt. Mehreres kommt zusammen, und nachts wartet es bis 8 Uhr.
        </OptionCard>
      </div>
      <FormError message={error} />
      {wishes && !isDenied && (
        <div className="mt-4">
          <Button look="secondary" onClick={test} disabled={busy}>
            Probe schicken
          </Button>
          {note && (
            <p role="status" className="mt-3">
              {note}
            </p>
          )}
        </div>
      )}
      <p className="mt-5 text-braun-leise">Ob es klingelt, bestimmt dein Gerät. Stumm oder mit Fokus bleibt es still.</p>
    </>
  );
}
