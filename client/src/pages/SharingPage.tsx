import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { type Person, SHOPPING_LIMITS, nameList } from '../../../shared/shopping.ts';
import { request } from '../api.ts';
import { Button } from '../components/Button.tsx';
import { FormError } from '../components/fields.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Page } from '../components/Page.tsx';
import { useToast } from '../components/Toast.tsx';
import { invite, stopSharing, synchronise, useShopping, withdrawInvite } from '../shopping/list.ts';
import { useAction } from '../useAction.ts';

/** Who is on the shopping list, who has been asked, and who could be. */
export function SharingPage() {
  const { state, error: listError } = useShopping();
  const [people, setPeople] = useState<Person[]>();
  const [loadError, setLoadError] = useState('');
  const { busy, error, run } = useAction();
  const toast = useToast();
  useEffect(() => void synchronise(), []);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      setPeople(await request<Person[]>('GET', '/shopping/people'));
    } catch (reason) {
      setLoadError((reason as Error).message);
    }
  }, []);
  const { members = [], invited = [] } = state?.sharing ?? {};
  // Whoever joined, left or was asked has to move from one part of the page to the other.
  const situation = JSON.stringify([members, invited]);
  useEffect(() => void load(), [load, situation]);

  const isFull = members.length + 1 >= SHOPPING_LIMITS.members;
  return (
    <Page title="Gemeinsam einkaufen" back={{ to: '/einkauf', label: 'Einkaufsliste' }}>
      {!state?.sharing ? (
        <LoadState error={listError} onRetry={synchronise} />
      ) : (
        <>
          {members.length > 0 ? (
            <Names title="Wer dabei ist" names={['Du', ...members]} />
          ) : (
            <p className="mb-5">Teilt euch eine Einkaufsliste, bis zu fünf Personen. Alle sehen und ändern dann alles, und im Laden seht ihr sofort, was schon abgehakt ist.</p>
          )}

          {invited.length > 0 && (
            <Names title="Eingeladen, noch ohne Antwort" names={invited.map(({ name }) => name)}>
              {(index) => {
                const { id, name } = invited[index]!;
                return (
                  <RowButton
                    label={`Einladung an ${name} zurückziehen`}
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await withdrawInvite(id);
                        toast(`Die Einladung an ${name} ist zurückgezogen.`);
                      })
                    }
                  >
                    Zurückziehen
                  </RowButton>
                );
              }}
            </Names>
          )}

          {isFull ? (
            <p className="mb-5">Ihr seid zu fünft. Mehr Personen passen nicht auf eine Liste.</p>
          ) : !people ? (
            <LoadState error={loadError} onRetry={() => void load()} />
          ) : people.length > 0 ? (
            <>
              <Names title={members.length > 0 ? 'Wer soll noch dazu?' : 'Mit wem?'} names={people.map(({ name }) => name)}>
                {(index) => {
                  const { id, name } = people[index]!;
                  return (
                    <RowButton
                      label={`${name} einladen`}
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await invite(id);
                          toast(`${name} ist eingeladen.`);
                        })
                      }
                    >
                      Einladen
                    </RowButton>
                  );
                }}
              </Names>
              <p className="mb-5 text-braun-leise">Erst wenn die Person annimmt, werden eure Listen zu einer. Eine Einladung gilt 14 Tage.</p>
            </>
          ) : (
            <p className="mb-5">Gerade gibt es sonst niemanden, den du einladen kannst.</p>
          )}
          <FormError message={error} />
          {members.length > 0 && <StopSharing others={members} />}
        </>
      )}
    </Page>
  );
}

function Names({ title, names, children }: { title: string; names: string[]; children?: (index: number) => ReactNode }) {
  return (
    <section className="mb-5">
      <h2 className="mb-1.5 font-sans text-[15px] font-extrabold text-braun-leise">{title}</h2>
      <ul aria-label={title} className="rounded-karte bg-creme px-4.5 shadow-karte max-[359px]:px-3">
        {names.map((name, index) => (
          <li key={name} className="flex min-h-14 items-center gap-3 border-t border-linie py-1.5 first:border-t-0">
            <span className="min-w-0 flex-1 font-bold wrap-anywhere">{name}</span>
            {children?.(index)}
          </li>
        ))}
      </ul>
    </section>
  );
}

function RowButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick(): void; children: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="min-h-11 flex-none cursor-pointer rounded-knopf border-[1.5px] border-oliv px-3.5 font-bold text-oliv disabled:opacity-60"
    >
      {children}
    </button>
  );
}

function StopSharing({ others }: { others: string[] }) {
  const [isAsking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const toast = useToast();
  if (!isAsking) {
    return (
      <Button look="danger" onClick={() => setAsking(true)}>
        Teilen beenden
      </Button>
    );
  }
  return (
    <div role="alertdialog" aria-label="Rückfrage" className="rounded-karte bg-kuerbis-hell p-4 text-espresso">
      <p className="mb-3 font-extrabold wrap-anywhere">
        Nicht mehr mit {nameList(others)} teilen? Du behältst eine Kopie der Liste mit allen Häkchen. Was ihr danach ändert, seht ihr nicht mehr voneinander.
      </p>
      <div className="flex flex-col gap-2.5">
        <Button look="secondary" autoFocus onClick={() => setAsking(false)}>
          Weiter teilen
        </Button>
        <Button
          look="danger"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await stopSharing();
              toast('Du hast jetzt wieder eine eigene Liste.');
            })
          }
        >
          Teilen beenden
        </Button>
        <FormError message={error} />
      </div>
    </div>
  );
}
