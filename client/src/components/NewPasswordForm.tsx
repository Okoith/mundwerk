import { type FormEvent, useState } from 'react';
import { type Session, request } from '../api.ts';
import { useSession } from '../session.tsx';
import { useAction } from '../useAction.ts';
import { Button } from './Button.tsx';
import { FormError, PasswordField } from './fields.tsx';

interface NewPasswordFormProps {
  askCurrent: boolean;
  onDone(session: Session): void;
}

export function NewPasswordForm({ askCurrent, onDone }: NewPasswordFormProps) {
  const { name } = useSession();
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [repeated, setRepeated] = useState('');
  const { busy, error, setError, run } = useAction();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (password !== repeated) {
      setError('Die beiden neuen Passwörter sind verschieden. Tippe sie noch einmal ein.');
      return;
    }
    void run(async () => {
      const body = askCurrent ? { currentPassword, password } : { password };
      onDone(await request<Session>('POST', '/password', body));
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {/* Tells the password manager whose password this is. Fields with display: none
          are skipped by some, so it is only moved out of sight. */}
      <input
        type="text"
        name="username"
        autoComplete="username"
        value={name}
        readOnly
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      />
      {askCurrent && (
        <PasswordField
          label="Bisheriges Passwort"
          name="current-password"
          autoComplete="current-password"
          required
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
        />
      )}
      <PasswordField
        label="Neues Passwort"
        hint="Mindestens 10 Zeichen. Ein kurzer Satz lässt sich gut merken."
        name="new-password"
        autoComplete="new-password"
        required
        minLength={10}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      <PasswordField
        label="Neues Passwort wiederholen"
        name="repeat-password"
        autoComplete="new-password"
        required
        value={repeated}
        onChange={(event) => setRepeated(event.target.value)}
      />
      <FormError message={error} />
      <Button type="submit" disabled={busy}>
        {busy ? 'Einen Moment …' : 'Passwort speichern'}
      </Button>
    </form>
  );
}
