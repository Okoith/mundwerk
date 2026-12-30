import { useNavigate } from 'react-router';
import { request } from '../api.ts';
import { useSessionState } from '../session.tsx';
import { useAction } from '../useAction.ts';
import { Button } from './Button.tsx';
import { FormError } from './fields.tsx';

export function LogoutButton() {
  const { setSession } = useSessionState();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();

  const logout = () =>
    run(async () => {
      await request('POST', '/logout');
      // The next person to log in on this phone starts at the beginning.
      await navigate('/', { replace: true });
      setSession(null);
    });

  return (
    <div className="flex flex-col gap-2">
      <Button look="secondary" onClick={logout} disabled={busy}>
        Abmelden
      </Button>
      <FormError message={error} />
    </div>
  );
}
