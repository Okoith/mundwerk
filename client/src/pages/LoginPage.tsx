import { type FormEvent, useState } from 'react';
import { type Session, request } from '../api.ts';
import { Button } from '../components/Button.tsx';
import { FormError, PasswordField, TextField } from '../components/fields.tsx';
import { WelcomeFrame } from '../components/WelcomeFrame.tsx';
import { useSessionState } from '../session.tsx';
import { useAction } from '../useAction.ts';

export function LoginPage() {
  const { setSession } = useSessionState();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => setSession(await request<Session>('POST', '/login', { name, password })));
  }

  return (
    <WelcomeFrame title="Schön, dass du da bist">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField
          label="Dein Name"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <PasswordField
          label="Passwort"
          name="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <FormError message={error} />
        <Button type="submit" disabled={busy}>
          {busy ? 'Einen Moment …' : 'Anmelden'}
        </Button>
        <p className="text-[15px] text-braun-leise">
          Passwort vergessen? Wer in der Familie die Konten verwaltet, gibt dir ein neues Startpasswort.
        </p>
      </form>
    </WelcomeFrame>
  );
}
