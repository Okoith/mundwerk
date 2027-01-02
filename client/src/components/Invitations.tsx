import { nameList } from '../../../shared/shopping.ts';
import { acceptInvite, declineInvite, useShopping } from '../shopping/list.ts';
import { useAction } from '../useAction.ts';
import { Button } from './Button.tsx';
import { FormError } from './fields.tsx';
import { useToast } from './Toast.tsx';

/** Who wants to shop together. Shown where nobody can miss it, until it is answered. */
export function Invitations() {
  const { state } = useShopping();
  return state?.sharing?.invitations.map((invitation) => <Invitation key={invitation.id} {...invitation} />);
}

function Invitation({ id, from, members }: { id: string; from: string; members: string[] }) {
  const { busy, error, run } = useAction();
  const toast = useToast();
  return (
    <section aria-label={`Einladung von ${from}`} className="mb-6 rounded-karte bg-creme p-4.5 shadow-karte">
      <h2 className="mb-1.5 text-xl leading-tight wrap-anywhere">{from} möchte mit dir einkaufen</h2>
      {members.length > 0 && (
        <p className="mb-2 wrap-anywhere">
          {nameList(members)} {members.length === 1 ? 'ist' : 'sind'} schon dabei.
        </p>
      )}
      <p className="mb-3.5">Nimmst du an, werden eure Einkaufslisten zu einer. Dann sehen und ändern alle alles, auch das, was jetzt auf deiner steht.</p>
      <div className="flex gap-2.5">
        <Button
          look="secondary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await declineInvite(id);
              toast('Die Einladung ist abgelehnt.');
            })
          }
        >
          Ablehnen
        </Button>
        <Button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await acceptInvite(id);
              toast(`Du kaufst jetzt gemeinsam mit ${nameList([from, ...members])} ein.`);
            })
          }
        >
          Annehmen
        </Button>
      </div>
      {error && (
        <div className="mt-3">
          <FormError message={error} />
        </div>
      )}
    </section>
  );
}
