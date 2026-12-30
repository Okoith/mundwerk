import { type UpdateStep, useUpdate } from '../update.ts';
import { Button } from './Button.tsx';

const messages: Record<UpdateStep, string> = {
  idle: '',
  searching: 'Ich schaue nach …',
  loading: 'Die neue Version wird geladen …',
  restarting: 'Mundwerk startet neu …',
  current: 'Du hast die neueste Version.',
  offline: 'Keine Verbindung zu Mundwerk. Prüf dein Internet und versuch es noch einmal.',
  slow: 'Das dauert gerade zu lange. Du kannst weitermachen und es später noch einmal versuchen.',
  failed: 'Das Update hat nicht geklappt. Versuch es in ein paar Minuten noch einmal.',
};

function Feedback({ step }: { step: UpdateStep }) {
  const isProblem = step === 'offline' || step === 'slow' || step === 'failed';
  return (
    <p role="status" className={`mt-2 empty:hidden ${isProblem ? 'font-bold text-rot' : ''}`}>
      {messages[step]}
    </p>
  );
}

/** For the start page. Shows up only when a new version is ready. */
export function UpdateNotice() {
  const { available, step, busy, start } = useUpdate();
  if (!available) return null;
  return (
    <section aria-label="Neue Version" className="mb-6 rounded-karte bg-creme p-4.5 shadow-karte">
      <h2 className="mb-3 text-xl leading-tight">Neue Version da</h2>
      <Button onClick={start} disabled={busy}>
        Jetzt laden
      </Button>
      <Feedback step={step} />
    </section>
  );
}

/** For "Mein Konto". */
export function VersionInfo() {
  const { available, step, busy, start } = useUpdate();
  return (
    <section aria-label="Version" className="mt-8 border-t border-linie pt-5">
      <p className="mb-3 text-braun-leise">Version {__APP_VERSION__}</p>
      <Button look="secondary" onClick={start} disabled={busy}>
        {available ? 'Neue Version laden' : 'Nach Update suchen'}
      </Button>
      <Feedback step={step} />
    </section>
  );
}
