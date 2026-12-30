import { Button } from '../components/Button.tsx';
import { WelcomeFrame } from '../components/WelcomeFrame.tsx';
import { useSessionState } from '../session.tsx';
import { useAction } from '../useAction.ts';

export function OfflinePage() {
  const { refresh } = useSessionState();
  const { busy, run } = useAction();
  return (
    <WelcomeFrame title="Gerade keine Verbindung">
      <p className="mb-5">
        Mundwerk ist nicht zu erreichen. Prüf, ob dein Handy Internet hat. Sobald es wieder klappt, geht es hier von
        selbst weiter.
      </p>
      <Button onClick={() => run(refresh)} disabled={busy}>
        {busy ? 'Einen Moment …' : 'Noch einmal versuchen'}
      </Button>
    </WelcomeFrame>
  );
}
