import { LogoutButton } from '../components/LogoutButton.tsx';
import { NewPasswordForm } from '../components/NewPasswordForm.tsx';
import { WelcomeFrame } from '../components/WelcomeFrame.tsx';
import { useSession, useSessionState } from '../session.tsx';

export function FirstPasswordPage() {
  const { name } = useSession();
  const { setSession } = useSessionState();
  return (
    <WelcomeFrame title="Leg dein Passwort fest">
      <p className="mb-5 wrap-anywhere">
        Hallo {name}! Das Startpasswort hat ausgedient. Denk dir ein eigenes aus, das nur du kennst.
      </p>
      <div className="flex flex-col gap-4">
        <NewPasswordForm askCurrent={false} onDone={setSession} />
        <LogoutButton />
      </div>
    </WelcomeFrame>
  );
}
