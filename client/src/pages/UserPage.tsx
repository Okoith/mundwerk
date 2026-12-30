import { type FormEvent, useState } from 'react';
import { useParams } from 'react-router';
import { type StartPassword, type User, request } from '../api.ts';
import { Button } from '../components/Button.tsx';
import { FormError, TextField } from '../components/fields.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Page } from '../components/Page.tsx';
import { StartPasswordCard } from '../components/StartPasswordCard.tsx';
import { UserPills } from '../components/StatusPill.tsx';
import { useSession, useSessionState } from '../session.tsx';
import { useAction } from '../useAction.ts';
import { useUsers } from '../useUsers.ts';

const back = { to: '/verwaltung/benutzer', label: 'Benutzer' };

export function UserPage() {
  const { id } = useParams();
  const { users, error, load, update } = useUsers();
  const user = users?.find((candidate) => candidate.id === id);

  if (user) return <UserDetails key={user.id} user={user} onChange={update} />;
  return (
    <Page title="Benutzer" back={back}>
      {users ? <p>Dieses Konto gibt es nicht.</p> : <LoadState error={error} onRetry={load} />}
    </Page>
  );
}

interface Question {
  text: string;
  confirm: string;
  action(): Promise<void>;
}

function UserDetails({ user, onChange }: { user: User; onChange(user: User): void }) {
  const isSelf = useSession().id === user.id;
  const { refresh } = useSessionState();
  const [name, setName] = useState(user.name);
  const [startPassword, setStartPassword] = useState<StartPassword>();
  const [question, setQuestion] = useState<Question>();
  const [done, setDone] = useState('');
  const { busy, error, run } = useAction();

  const change = async (changes: Partial<{ name: string; active: boolean; isAdmin: boolean }>, message: string) => {
    const changed = await request<User>('PATCH', `/admin/users/${user.id}`, changes);
    onChange(changed);
    setName(changed.name);
    setDone(message);
    // The own name is also shown elsewhere.
    if (isSelf) await refresh();
  };

  const act = (action: () => Promise<void>) => {
    setDone('');
    setQuestion(undefined);
    void run(action);
  };

  function rename(event: FormEvent) {
    event.preventDefault();
    act(() => change({ name }, 'Der neue Name gilt ab jetzt, auch beim Anmelden.'));
  }

  async function createStartPassword() {
    const created = await request<StartPassword>('POST', `/admin/users/${user.id}/start-password`);
    onChange(created.user);
    setStartPassword(created);
  }

  const locked = user.status === 'locked';
  return (
    <Page title={user.name} back={back}>
      <div className="flex flex-col gap-5">
        <UserPills status={user.status} isAdmin={user.isAdmin} />
        {startPassword && <StartPasswordCard key={startPassword.startPassword} {...startPassword} />}

        <form onSubmit={rename} className="flex flex-col gap-3">
          <TextField
            label="Name"
            name="user"
            autoComplete="off"
            autoCapitalize="words"
            maxLength={40}
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Button look="secondary" type="submit" disabled={busy || name.trim() === user.name}>
            Umbenennen
          </Button>
        </form>

        <p role="status" className="rounded-knopf bg-salbei px-4 py-3 text-oliv-dunkel empty:hidden">
          {done}
        </p>
        <FormError message={error} />

        {isSelf ? (
          <p className="text-[15px] text-braun-leise">
            Das bist du. Sperren und das Admin-Recht entziehen kann nur jemand anderes. Dein Passwort änderst du unter
            „Mein Konto“.
          </p>
        ) : question ? (
          <div role="alertdialog" aria-label="Rückfrage" className="rounded-karte bg-kuerbis-hell p-4.5 text-espresso">
            <p className="mb-4 font-bold wrap-anywhere">{question.text}</p>
            <div className="flex flex-col gap-3">
              <Button onClick={() => act(question.action)} autoFocus>
                {question.confirm}
              </Button>
              <Button look="secondary" onClick={() => setQuestion(undefined)}>
                Abbrechen
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <Button
              look="secondary"
              disabled={busy}
              onClick={() =>
                setQuestion({
                  text: `${user.name} wird überall abgemeldet und braucht das neue Startpasswort, um wieder hineinzukommen.`,
                  confirm: 'Startpasswort erzeugen',
                  action: createStartPassword,
                })
              }
            >
              Neues Startpasswort
            </Button>
            <Button
              look="secondary"
              disabled={busy}
              onClick={() =>
                user.isAdmin
                  ? act(() => change({ isAdmin: false }, `${user.name} ist kein Admin mehr.`))
                  : setQuestion({
                      text: `${user.name} darf dann alle Rezepte ändern und löschen und alle Konten verwalten.`,
                      confirm: 'Zum Admin machen',
                      action: () => change({ isAdmin: true }, `${user.name} ist jetzt Admin.`),
                    })
              }
            >
              {user.isAdmin ? 'Admin-Recht entziehen' : 'Zum Admin machen'}
            </Button>
            {locked ? (
              <Button
                look="secondary"
                disabled={busy}
                onClick={() => act(() => change({ active: true }, `${user.name} kann sich wieder anmelden.`))}
              >
                Konto entsperren
              </Button>
            ) : (
              <Button
                look="danger"
                disabled={busy}
                onClick={() =>
                  setQuestion({
                    text: `${user.name} wird sofort abgemeldet und kommt nicht mehr hinein. Die Rezepte bleiben. Du kannst das Konto jederzeit entsperren.`,
                    confirm: 'Konto sperren',
                    action: () => change({ active: false }, `${user.name} ist gesperrt.`),
                  })
                }
              >
                Konto sperren
              </Button>
            )}
          </div>
        )}
      </div>
    </Page>
  );
}
