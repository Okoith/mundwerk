import { type FormEvent, useState } from 'react';
import { type StartPassword, request } from '../api.ts';
import { Button } from '../components/Button.tsx';
import { FormError, TextField } from '../components/fields.tsx';
import { Page } from '../components/Page.tsx';
import { StartPasswordCard } from '../components/StartPasswordCard.tsx';
import { useAction } from '../useAction.ts';

const back = { to: '/verwaltung/benutzer', label: 'Benutzer' };

export function NewUserPage() {
  const [name, setName] = useState('');
  const [created, setCreated] = useState<StartPassword>();
  const { busy, error, run } = useAction();

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => setCreated(await request<StartPassword>('POST', '/admin/users', { name })));
  }

  if (created) {
    return (
      <Page title="Konto angelegt" back={back}>
        <StartPasswordCard {...created} />
      </Page>
    );
  }
  return (
    <Page title="Benutzer anlegen" back={back}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {/* Not the own name, so the password manager should stay out of it. */}
        <TextField
          label="Name"
          hint="Damit meldet sich die Person an. Groß oder klein ist egal."
          name="new-user"
          autoComplete="off"
          autoCapitalize="words"
          maxLength={40}
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <FormError message={error} />
        <Button type="submit" disabled={busy}>
          {busy ? 'Einen Moment …' : 'Konto anlegen'}
        </Button>
      </form>
    </Page>
  );
}
