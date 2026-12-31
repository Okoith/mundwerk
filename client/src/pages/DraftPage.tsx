import { type ReactNode, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { type Draft, countWords } from '../../../shared/draft.ts';
import type { Recipe } from '../../../shared/recipe.ts';
import { ApiError, request } from '../api.ts';
import { Button } from '../components/Button.tsx';
import { FormError } from '../components/fields.tsx';
import { CheckIcon } from '../components/icons.tsx';
import { PhotoViewer } from '../components/PhotoViewer.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Page } from '../components/Page.tsx';
import { useToast } from '../components/Toast.tsx';
import { type DraftStore, draftStore, isFinished } from '../editor/draft.ts';
import { Editor } from '../editor/Editor.tsx';
import { toForm } from '../editor/form.ts';
import { clock } from '../format.ts';
import { useSession } from '../session.tsx';
import { useAction } from '../useAction.ts';
import { usePolling } from '../usePolling.ts';

const BACK = { to: '/', label: 'Start' };
export const isInProgress = ({ status }: Pick<Draft, 'status'>) => status !== 'ready' && status !== 'failed' && status !== 'asking';

/** From the recording or the photos to the recipe: first how far it got, then the editor. */
export function DraftPage() {
  const { id = '' } = useParams();
  return <OneDraft key={id} id={id} />;
}

function OneDraft({ id }: { id: string }) {
  const user = useSession();
  const [store] = useState(() => draftStore(user.id, id));
  const { data: draft, setData, error, refresh } = usePolling<Draft>(`/drafts/${id}`, 2000, isInProgress);
  const isGone = error instanceof ApiError && error.code === 'draft_gone';

  if (isGone) return <Gone id={id} store={store} />;
  if (draft?.result) return <Review draft={draft} store={store} />;
  return (
    <main className="relative min-h-0 flex-1 overflow-y-auto">
      {draft?.status === 'asking' ? (
        <Choice
          draft={draft}
          onChange={(next) => {
            setData(next);
            refresh();
          }}
        />
      ) : draft ? (
        <Progress
          draft={draft}
          isOffline={Boolean(error)}
          onChange={(next) => {
            setData(next);
            refresh();
          }}
        />
      ) : (
        <Page title="Dein Rezept wird aufgeschrieben" back={BACK}>
          <LoadState error={error?.message ?? ''} onRetry={refresh} />
        </Page>
      )}
    </main>
  );
}

function Review({ draft, store }: { draft: Draft; store: DraftStore }) {
  const [start] = useState(() => ({ id: draft.id, baseVersion: null, form: toForm(draft.result!.recipe, draft.result!.quotes), questions: draft.result!.questions }));
  const isPhotographed = draft.kind === 'photos';
  const editor = (
    <Editor
      title="Passt das so?"
      hint="Alles lässt sich antippen und ändern."
      isPhotographed={isPhotographed}
      start={start}
      store={store}
      exit="/"
      savedText="Gespeichert. Die Familie kann es jetzt nachkochen."
      discardText={`Diesen Entwurf mit ${isPhotographed ? 'den Fotos' : 'der Aufnahme'} verwerfen?`}
      onDiscardDraft={() => discard(draft.id)}
    />
  );
  return isPhotographed ? <Beside draft={draft}>{editor}</Beside> : editor;
}

const urlsOf = ({ id, photos }: Draft) => photos.map((photo) => `/api/drafts/${id}/photos/${photo}`);

/** The photos above the editor, or beside it if there is room. They stay while it scrolls. */
function Beside({ draft, children }: { draft: Draft; children: ReactNode }) {
  const [isOpen, setOpen] = useState(true);
  return (
    <div className="flex min-h-0 flex-1 flex-col @min-[600px]:flex-row">
      <section
        aria-label="Fotos zum Vergleichen"
        className={`flex flex-none flex-col bg-espresso pt-[env(safe-area-inset-top)] text-creme ${isOpen ? 'h-[42%] @min-[600px]:h-auto @min-[600px]:w-[44%]' : '@min-[600px]:w-36'}`}
      >
        {isOpen && <PhotoViewer photos={urlsOf(draft)} />}
        <div className="flex flex-none items-center justify-between gap-2 px-seite pb-1 @max-[599px]:min-h-12 @min-[600px]:flex-wrap">
          <p className="text-[15px] font-bold">Vergleich die Mengen mit dem Foto.</p>
          <button type="button" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)} className="min-h-11 flex-none cursor-pointer font-extrabold underline">
            {isOpen ? 'Zuklappen' : 'Foto zeigen'}
          </button>
        </div>
      </section>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}

/** Several recipes were on the photos. */
function Choice({ draft, onChange }: { draft: Draft; onChange(draft: Draft): void }) {
  const { busy, error, run } = useAction();
  return (
    <Page title="Welches Rezept meinst du?" back={BACK}>
      <p className="-mt-2 mb-5 text-braun-leise">Auf deinen Fotos stehen mehrere. Mundwerk schreibt eins davon auf.</p>
      <ul className="flex flex-col gap-3">
        {draft.choices.map((recipe) => (
          <li key={recipe}>
            <Button
              look="secondary"
              className="h-auto! py-3 wrap-anywhere"
              disabled={busy}
              onClick={() => void run(async () => onChange(await request<Draft>('POST', `/drafts/${draft.id}/choice`, { recipe })))}
            >
              {recipe}
            </Button>
          </li>
        ))}
      </ul>
      <div className="mt-5 flex flex-col gap-3">
        <FormError message={error} />
        <Discard draft={draft} />
      </div>
    </Page>
  );
}

async function discard(id: string) {
  try {
    await request('DELETE', `/drafts/${id}`);
  } catch (reason) {
    // Already gone, for example by an attempt whose answer got lost.
    if (!(reason instanceof ApiError) || reason.code !== 'draft_gone') throw reason;
  }
}

/** Saved, but the answer got lost. Or discarded on another phone. */
function Gone({ id, store }: { id: string; store: DraftStore }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [stored] = useState(() => store.load());
  const [isMissing, setMissing] = useState(false);
  useEffect(() => {
    request<Recipe>('GET', `/recipes/${id}`)
      .then((recipe) => {
        // Something was typed after sending. The editor can deal with that.
        if (stored && !isFinished(stored, recipe)) return setMissing(true);
        store.clear();
        toast(`„${recipe.title}“ ist schon gespeichert.`);
        void navigate(`/rezepte/${id}`, { replace: true });
      })
      .catch(() => setMissing(true));
  }, []);
  if (isMissing && stored) {
    return (
      <Editor
        title="Passt das so?"
        hint="Alles lässt sich antippen und ändern."
        start={stored}
        store={store}
        exit="/"
        savedText="Gespeichert. Die Familie kann es jetzt nachkochen."
        discardText="Diesen Entwurf verwerfen?"
        onDiscardDraft={() => discard(id)}
      />
    );
  }
  return (
    <main className="relative min-h-0 flex-1 overflow-y-auto">
      <Page title="Entwurf" back={BACK}>
        {isMissing ? <p>Diesen Entwurf gibt es nicht mehr.</p> : <p className="appear-late text-braun-leise">Einen Moment …</p>}
      </Page>
    </main>
  );
}

function remainingText(seconds: number): string {
  if (seconds > 90) return `noch etwa ${Math.round(seconds / 60)} Minuten`;
  if (seconds > 50) return 'noch etwa eine Minute';
  return `noch etwa ${Math.max(Math.ceil(seconds / 10), 1) * 10} Sekunden`;
}

function Progress({ draft, isOffline, onChange }: { draft: Draft; isOffline: boolean; onChange(draft: Draft): void }) {
  const { id, kind, status, isWaiting, seconds, transcript, progress, photos } = draft;
  const { busy, error, run } = useAction();
  const hasFailed = status === 'failed';
  const act = (path: string) => void run(async () => onChange(await request<Draft>('POST', `/drafts/${id}/${path}`)));
  const listening = isWaiting ? 'Gleich bist du dran' : progress?.remainingSeconds != null ? remainingText(progress.remainingSeconds) : 'geht gleich los';

  return (
    <Page title={hasFailed ? 'Das hat nicht geklappt' : 'Dein Rezept wird aufgeschrieben'} back={BACK}>
      {!hasFailed && (
        <p className="-mt-2 mb-5 text-braun-leise">Du kannst die App solange schließen. Es wartet dann auf der Startseite.</p>
      )}
      <ol className="divide-y divide-linie rounded-karte bg-creme px-4.5 py-1.5 shadow-karte">
        {kind === 'photos' ? (
          <>
            <Row state="done" title="Fotos gespeichert">
              {photos.length === 1 ? 'Ein Foto' : `${photos.length} Fotos`}
            </Row>
            <Row state={hasFailed ? 'failed' : isWaiting ? 'open' : 'now'} title="Lesen">
              {hasFailed ? 'hat nicht geklappt' : isWaiting ? 'Gleich bist du dran' : 'Claude schreibt ab, was auf den Fotos steht'}
              {!hasFailed && !isWaiting && <Bar label="Lesen" />}
            </Row>
          </>
        ) : (
          <Row state="done" title="Aufnahme gespeichert">
            {seconds !== null && `${clock(seconds)} Minuten`}
          </Row>
        )}
        {kind === 'recording' && (
          <>
            {transcript === null ? (
              <Row state={hasFailed ? 'failed' : isWaiting ? 'open' : 'now'} title="Zuhören">
                {hasFailed ? 'hat nicht geklappt' : listening}
                {!hasFailed && !isWaiting && <Bar label="Zuhören" share={progress?.share || undefined} />}
              </Row>
            ) : (
              <Row state="done" title="Zugehört">
                {countWords(transcript)} Wörter verstanden
              </Row>
            )}
            <Row state={transcript === null ? 'open' : hasFailed ? 'failed' : isWaiting ? 'open' : 'now'} title="Aufräumen">
              {transcript === null ? 'Zutaten und Schritte sortieren' : hasFailed ? 'hat nicht geklappt' : isWaiting ? 'Gleich bist du dran' : 'dauert meist unter einer Minute'}
              {transcript !== null && !hasFailed && !isWaiting && <Bar label="Aufräumen" />}
            </Row>
          </>
        )}
        <Row state="open" title="Prüfen">
          Du schaust noch einmal drüber
        </Row>
      </ol>

      <div className="mt-5 flex flex-col gap-3">
        <p role="status" className="empty:hidden">
          {isOffline && 'Gerade keine Verbindung. Ich versuche es weiter, dein Rezept geht nicht verloren.'}
        </p>
        <FormError message={error} />
        {hasFailed && (
          <>
            <p role="alert" className="rounded-knopf bg-kuerbis-hell px-4 py-3 font-bold text-espresso">
              {draft.error}
            </p>
            <Button disabled={busy} onClick={() => act('retry')}>
              Noch einmal versuchen
            </Button>
            {transcript !== null && (
              <Button look="secondary" disabled={busy} onClick={() => act('text')}>
                {kind === 'photos' ? 'Mit der Abschrift weitermachen' : 'Mit dem gehörten Text weitermachen'}
              </Button>
            )}
          </>
        )}
        <Discard draft={draft} />
      </div>
    </Page>
  );
}

function Discard({ draft: { id, kind, photos } }: { draft: Draft }) {
  const { busy, error, run } = useAction();
  const [isAsking, setAsking] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();
  const isOne = kind === 'recording' || photos.length === 1;
  const what = kind === 'recording' ? 'Aufnahme' : isOne ? 'Foto' : 'Fotos';
  return (
    <>
      <FormError message={error} />
        {isAsking ? (
          <div role="alertdialog" aria-label="Rückfrage" className="rounded-karte bg-kuerbis-hell p-4 text-espresso">
            <p className="mb-3 font-extrabold">{kind === 'recording' ? 'Diese Aufnahme verwerfen? Sie ist' : isOne ? 'Dieses Foto verwerfen? Es ist' : 'Diese Fotos verwerfen? Sie sind'} dann weg.</p>
            <div className="flex flex-wrap gap-2.5 *:flex-auto">
              <button type="button" autoFocus onClick={() => setAsking(false)} className="min-h-12.5 cursor-pointer rounded-knopf bg-oliv px-4 font-extrabold text-creme">
                Behalten
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await discard(id);
                    void navigate('/', { replace: true });
                    toast(`${what} verworfen.`);
                  })
                }
                className="min-h-12.5 cursor-pointer rounded-knopf border-2 border-espresso px-4 font-extrabold"
              >
                Verwerfen
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setAsking(true)} className="min-h-12.5 cursor-pointer font-bold text-rot underline">
            {what} verwerfen
          </button>
        )}
    </>
  );
}

const marks = {
  done: 'bg-oliv text-creme',
  now: 'border-2 border-kuerbis',
  open: 'border-2 border-kante',
  failed: 'bg-rot text-creme',
};

function Row({ state, title, children }: { state: keyof typeof marks; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3.5 py-4.5" aria-current={state === 'now' ? 'step' : undefined}>
      <span className={`mt-0.5 grid size-8 flex-none place-items-center rounded-full ${marks[state]}`}>
        {state === 'done' && <CheckIcon size={20} />}
        {state === 'now' && <span className="size-3.5 rounded-full bg-kuerbis" />}
        {state === 'failed' && <span className="font-extrabold">!</span>}
      </span>
      <div className="min-w-0 flex-1 text-[15px] text-braun-leise">
        <p className={`text-base ${state === 'open' ? '' : 'font-extrabold text-braun'}`}>{title}</p>
        {children}
      </div>
    </li>
  );
}

/** Without a share it only says that something is happening. */
function Bar({ label, share }: { label: string; share?: number | undefined }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={share === undefined ? undefined : Math.round(share * 100)}
      className="mt-3 h-3 overflow-hidden rounded-full bg-linie"
    >
      {share === undefined ? (
        <div className="progress-unknown h-full w-1/3 rounded-full bg-kuerbis" />
      ) : (
        <div className="h-full rounded-full bg-kuerbis transition-[width] duration-1000" style={{ width: `${share * 100}%` }} />
      )}
    </div>
  );
}
