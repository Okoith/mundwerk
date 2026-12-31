import { Button, ButtonLink } from '../components/Button.tsx';
import { WelcomeFrame } from '../components/WelcomeFrame.tsx';
import { cookingPath, useCooking } from '../cooking/store.ts';
import { useSessionState } from '../session.tsx';
import { useAction } from '../useAction.ts';

/** `hasList` if this phone knows a shopping list, which also works now. */
export function OfflinePage({ hasList = false }: { hasList?: boolean }) {
  const { refresh } = useSessionState();
  const { cooking } = useCooking();
  const { busy, run } = useAction();
  return (
    <WelcomeFrame title="Gerade keine Verbindung">
      <p className="mb-5">
        Mundwerk ist nicht zu erreichen. Prüf, ob dein Handy Internet hat. Sobald es wieder klappt, geht es hier von
        selbst weiter.
      </p>
      <div className="flex flex-col gap-3">
        {cooking && <ButtonLink to={cookingPath(cooking)}>{`„${cooking.recipe.title}“ weiterkochen`}</ButtonLink>}
        {hasList && <ButtonLink to="/einkauf">Einkaufsliste öffnen</ButtonLink>}
        <Button look={hasList ? 'secondary' : 'primary'} onClick={() => run(refresh)} disabled={busy}>
          {busy ? 'Einen Moment …' : 'Noch einmal versuchen'}
        </Button>
      </div>
    </WelcomeFrame>
  );
}
