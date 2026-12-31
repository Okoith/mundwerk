import { type FormEvent, useState } from 'react';
import { type McpKey, request } from '../api.ts';
import { Button } from '../components/Button.tsx';
import { CopyButton } from '../components/CopyButton.tsx';
import { FormError, TextField } from '../components/fields.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Page } from '../components/Page.tsx';
import { useAction } from '../useAction.ts';
import { useLoad } from '../useLoad.ts';

const address = `${window.location.origin}/mcp`;

const formatDate = new Intl.DateTimeFormat('de', { dateStyle: 'medium' });
const formatTime = new Intl.DateTimeFormat('de', { dateStyle: 'medium', timeStyle: 'short' });

/** Personal keys for Claude, and how to use them. */
export function ClaudePage() {
  const { data: keys, setData: setKeys, error: loadError, load } = useLoad<McpKey[]>('/mcp-keys');
  const [name, setName] = useState('');
  const [created, setCreated] = useState<{ entry: McpKey; key: string }>();
  const [question, setQuestion] = useState<McpKey>();
  const [done, setDone] = useState('');
  const { busy, error, run } = useAction();

  function create(event: FormEvent) {
    event.preventDefault();
    setDone('');
    void run(async () => {
      const result = await request<{ entry: McpKey; key: string }>('POST', '/mcp-keys', { name });
      setCreated(result);
      setKeys((list = []) => [result.entry, ...list]);
      setName('');
    });
  }

  function revoke(entry: McpKey) {
    setQuestion(undefined);
    setDone('');
    void run(async () => {
      await request('DELETE', `/mcp-keys/${entry.id}`);
      setKeys((list = []) => list.filter(({ id }) => id !== entry.id));
      if (created?.entry.id === entry.id) setCreated(undefined);
      setDone(`„${entry.name}“ ist widerrufen. Claude kommt damit nicht mehr hinein.`);
    });
  }

  return (
    <Page title="Mit Claude verbinden" back={{ to: '/konto', label: 'Mein Konto' }}>
      <p>
        Claude kann im Chat eure Rezepte suchen und lesen, neue für dich aufschreiben und deine eigenen ändern. Löschen
        kann Claude nichts.
      </p>

      <h2 className="mt-7 mb-3 text-[22px]">Schlüssel</h2>
      {created ? (
        <div className="rounded-karte bg-salbei p-4.5 text-oliv-dunkel">
          <h3 className="font-serif text-xl leading-tight wrap-anywhere">Schlüssel „{created.entry.name}“</h3>
          <p className="my-4 rounded-knopf bg-creme px-3 py-4 text-center font-extrabold text-braun wrap-anywhere select-all">{created.key}</p>
          <CopyButton
            key={created.key}
            text={created.key}
            label="Schlüssel kopieren"
            fallback="Kopieren geht hier nicht. Tippe lange auf den Schlüssel und kopiere ihn selbst."
          />
          <p className="mt-4 mb-4">
            Er wird nur dieses eine Mal gezeigt. Gib ihn nur bei Claude ein. Wer ihn hat, kann in deinem Namen Rezepte
            aufschreiben.
          </p>
          <Button look="secondary" onClick={() => setCreated(undefined)}>
            Fertig
          </Button>
        </div>
      ) : (
        <form onSubmit={create} className="flex flex-col gap-3">
          <TextField
            label="Name für den Schlüssel"
            hint="Damit du ihn später wiedererkennst."
            autoComplete="off"
            maxLength={40}
            required
            placeholder="z. B. Mein Claude"
            className="placeholder:text-braun-leise"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Button type="submit" disabled={busy || !name.trim()}>
            Schlüssel erzeugen
          </Button>
        </form>
      )}
      <div className="mt-3 empty:hidden">{error && <FormError message={error} />}</div>
      <p role="status" className="mt-3 rounded-knopf bg-salbei px-4 py-3 text-oliv-dunkel wrap-anywhere empty:hidden">
        {done}
      </p>

      <div className="mt-5 empty:hidden">
        {!keys ? (
          <LoadState error={loadError} onRetry={load} />
        ) : (
          keys.length > 0 && (
            <ul className="flex flex-col gap-3">
              {keys.map((entry) => (
                <li key={entry.id} className="rounded-karte bg-creme px-4.5 py-3 shadow-karte">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-serif text-lg leading-tight wrap-anywhere">{entry.name}</p>
                      <p className="mt-1 text-[15px] text-braun-leise">
                        Erzeugt am {formatDate.format(new Date(entry.createdAt))}
                        <br />
                        {entry.lastUsedAt ? `Zuletzt benutzt: ${formatTime.format(new Date(entry.lastUsedAt))}` : 'Noch nie benutzt'}
                      </p>
                    </div>
                    {question?.id !== entry.id && (
                      <button
                        type="button"
                        aria-label={`Schlüssel ${entry.name} widerrufen`}
                        disabled={busy}
                        onClick={() => setQuestion(entry)}
                        className="min-h-11 flex-none cursor-pointer px-1 font-bold text-rot underline"
                      >
                        Widerrufen
                      </button>
                    )}
                  </div>
                  {question?.id === entry.id && (
                    <div role="alertdialog" aria-label="Rückfrage" className="mt-3 mb-1 rounded-knopf bg-kuerbis-hell p-4 text-espresso">
                      <p className="mb-3 font-bold">Claude kommt mit diesem Schlüssel dann sofort nicht mehr hinein.</p>
                      <div className="flex flex-col gap-3">
                        <Button onClick={() => revoke(entry)} autoFocus>
                          Schlüssel widerrufen
                        </Button>
                        <Button look="secondary" onClick={() => setQuestion(undefined)}>
                          Abbrechen
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        )}
      </div>

      <h2 className="mt-7 mb-3 text-[22px]">So geht es</h2>
      <p className="mb-3">Am besten am Computer. Die Namen der Knöpfe können bei Claude etwas anders lauten.</p>
      <ol className="flex list-decimal flex-col gap-2.5 pl-6 marker:font-bold">
        <li>Erzeug oben einen Schlüssel und kopiere ihn.</li>
        <li>
          Öffne bei Claude die Einstellungen für Connectors, tippe auf „Add“ und dann auf „Add custom connector“.
        </li>
        <li>
          Trag diese Adresse ein:
          <p className="my-3 rounded-knopf bg-creme px-2 py-3 text-center text-[15px] font-bold wrap-anywhere select-all">{address}</p>
          <CopyButton
            text={address}
            label="Adresse kopieren"
            fallback="Kopieren geht hier nicht. Tippe lange auf die Adresse und kopiere sie selbst."
          />
        </li>
        <li>
          Wähle bei der Anmeldung („Sign-in method“) „API key“, füg den Schlüssel ein und nimm bei „Send as“ den Eintrag
          „Authorization: Bearer“.
        </li>
        <li>
          Gibt es „API key“ nicht, wähle „No sign-in“ und leg unter „Request headers“ die Kopfzeile „Authorization“ an.
          Schreib dort „Bearer“, ein Leerzeichen und dann den Schlüssel.
        </li>
        <li>Frag Claude zum Beispiel: „Welche Suppen haben wir in Mundwerk?“</li>
      </ol>
      <p className="mt-4 text-[15px] text-braun-leise">
        Claude zeigt dir ein Rezept immer zuerst im Chat. Lies es durch, bevor du dem Speichern zustimmst.
      </p>
    </Page>
  );
}
