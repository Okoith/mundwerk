import { useState } from 'react';
import { useNavigate } from 'react-router';
import { request } from '../api.ts';
import { useSessionState } from '../session.tsx';
import { closeCooking } from '../cooking/store.ts';
import { closePush } from '../push/device.ts';
import { closeList, countUnsent } from '../shopping/list.ts';
import { useAction } from '../useAction.ts';
import { Button } from './Button.tsx';
import { FormError } from './fields.tsx';

export function LogoutButton() {
  const { setSession } = useSessionState();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const [unsent, setUnsent] = useState(0);

  const logout = (isSure: boolean) =>
    run(async () => {
      const count = isSure ? 0 : await countUnsent();
      setUnsent(count);
      if (count > 0) return;
      await request('POST', '/logout');
      await closeList();
      // First, so that ending the timers is no reason for another request.
      closePush();
      closeCooking();
      // The next person to log in on this phone starts at the beginning.
      await navigate('/', { replace: true });
      setSession(null);
    });

  return (
    <div className="flex flex-col gap-2">
      <Button look="secondary" onClick={() => logout(false)} disabled={busy}>
        Abmelden
      </Button>
      {unsent > 0 && (
        <div role="alertdialog" aria-label="Rückfrage" className="rounded-karte bg-kuerbis-hell p-4 text-espresso">
          <p className="mb-3 font-extrabold">
            {unsent === 1 ? 'Eine Änderung' : `${unsent} Änderungen`} an deiner Einkaufsliste {unsent === 1 ? 'ist' : 'sind'} noch nicht beim Server. Beim Abmelden
            {unsent === 1 ? ' geht sie' : ' gehen sie'} verloren.
          </p>
          <div className="flex flex-col gap-2.5">
            <Button look="secondary" autoFocus onClick={() => setUnsent(0)}>
              Angemeldet bleiben
            </Button>
            <Button look="danger" onClick={() => logout(true)} disabled={busy}>
              Trotzdem abmelden
            </Button>
          </div>
        </div>
      )}
      <FormError message={error} />
    </div>
  );
}
