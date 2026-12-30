import { useNavigate } from 'react-router';
import { NewPasswordForm } from '../components/NewPasswordForm.tsx';
import { Page } from '../components/Page.tsx';
import { useSessionState } from '../session.tsx';

export function PasswordPage() {
  const navigate = useNavigate();
  const { setSession } = useSessionState();
  return (
    <Page title="Passwort ändern" back={{ to: '/konto', label: 'Mein Konto' }}>
      <NewPasswordForm
        askCurrent
        onDone={(session) => {
          setSession(session);
          void navigate('/konto', { replace: true, state: { passwordChanged: true } });
        }}
      />
    </Page>
  );
}
