import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { MAX_PAGES } from '../../../shared/draft.ts';
import { request, upload } from '../api.ts';
import { Button } from '../components/Button.tsx';
import { FormError } from '../components/fields.tsx';
import { BackIcon, CrossIcon, DownIcon, UpIcon } from '../components/icons.tsx';
import { useToast } from '../components/Toast.tsx';
import { newKey } from '../editor/form.ts';
import { PickButtons } from '../editor/PhotoField.tsx';
import { type PagePhoto, type PageSet, findPages, forgetPages, keepPages } from '../pagePhotos.ts';
import { preparePhoto } from '../photos.ts';
import { useSession } from '../session.tsx';
import { useAction } from '../useAction.ts';

/** "Rezept fotografieren". Nothing is sent before someone has said so. */
export function PhotographPage() {
  const user = useSession();
  const [pages, setPages] = useState<PageSet>();
  const latest = useRef(pages);
  const [isKept, setKept] = useState(true);
  const [wasThere, setWasThere] = useState(false);
  const [share, setShare] = useState(0);
  const [isAsking, setAsking] = useState(false);
  const { busy, error, setError, run } = useAction();
  const sending = useRef<AbortController>(undefined);
  /** One after the other, otherwise an older state could be written last. */
  const writing = useRef<Promise<unknown>>(Promise.resolve());
  const navigate = useNavigate();
  const toast = useToast();

  useEffect(() => {
    let isGone = false;
    void findPages(user.id).then((found) => {
      if (isGone) return;
      setWasThere(Boolean(found?.photos.length));
      latest.current = found ?? { id: newKey(), startedAt: Date.now(), photos: [] };
      setPages(latest.current);
    });
    return () => {
      isGone = true;
      sending.current?.abort();
    };
  }, []);

  function change(update: (photos: PagePhoto[]) => PagePhoto[]) {
    const next = { ...latest.current!, photos: update(latest.current!.photos) };
    latest.current = next;
    setPages(next);
    setError('');
    setWasThere(false);
    writing.current = writing.current.then(async () => setKept(await keepPages(user.id, next)));
  }

  const photos = pages?.photos ?? [];
  const add = (photo: File) => {
    if (latest.current!.photos.length >= MAX_PAGES) return setError(`Mehr als ${MAX_PAGES} Fotos gehen nicht für ein Rezept.`);
    change((all) => [...all, { id: newKey(), photo }]);
  };
  const move = (index: number, by: number) =>
    index + by >= 0 && index + by < photos.length && change((all) => all.with(index, all[index + by]!).with(index + by, all[index]!));

  const send = () =>
    run(async () => {
      setShare(0);
      sending.current = new AbortController();
      const { signal } = sending.current;
      const { id, photos } = latest.current!;
      try {
        for (const [index, { id: photoId, photo }] of photos.entries()) {
          const report = (part: number) => setShare((index + part) / photos.length);
          const reply = await upload<{ isSaved: boolean }>(`/drafts/${id}/photos/${photoId}`, await preparePhoto(photo), report, signal);
          if (!reply.isSaved) continue;
          await forgetPages(user.id);
          void navigate(`/rezepte/${id}`, { replace: true });
          return toast('Dieses Rezept war schon gespeichert.');
        }
        await request('POST', `/drafts/${id}/photos`, { photos: photos.map((photo) => photo.id) });
        // Only now. The server has written them to its disk.
        await forgetPages(user.id);
        void navigate(`/entwurf/${id}`, { replace: true });
      } catch (reason) {
        if (!signal.aborted) throw reason;
      }
    });

  return (
    <>
      <title>Rezept fotografieren · Mundwerk</title>
      <main inert={busy} className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-seite pt-[max(26px,env(safe-area-inset-top))] pb-7">
          <Link to="/neu" className="-mt-3 mb-1 -ml-1.5 inline-flex min-h-11 items-center gap-1 pr-3 font-bold text-oliv">
            <BackIcon size={22} />
            Zurück
          </Link>
          <h1 className="text-[31px] leading-[1.1]">Rezept fotografieren</h1>
          <p className="mt-2 text-braun-leise">
            Aus einem Buch, einer Zeitschrift, von Hand geschrieben oder als Screenshot. Bis zu {MAX_PAGES} Fotos für ein Rezept.
          </p>
          <ul className="mt-4 flex flex-wrap gap-2">
            {['Gerade von oben', 'Gutes Licht', 'Ganze Seite'].map((hint) => (
              <li key={hint} className="rounded-full bg-salbei px-4 py-2 text-[15px] font-bold text-oliv-dunkel">
                {hint}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[15px] text-braun-leise">Zum Lesen gehen die Fotos an Claude.</p>
          <div role="status" className="empty:hidden">
            {wasThere && <p className="mt-4 rounded-knopf bg-salbei px-4 py-3 text-oliv-dunkel">Deine Fotos vom letzten Mal sind noch da.</p>}
          </div>
          {!isKept && photos.length > 0 && (
            <p role="alert" className="mt-4 rounded-knopf bg-kuerbis-hell px-4 py-3 font-bold text-espresso">
              Dein Handy merkt sich gerade keine Fotos. Schick sie ab, bevor du die App schließt.
            </p>
          )}

          <ol aria-label="Fotos" className="mt-5 flex flex-col gap-3.5 empty:hidden">
            {photos.map((photo, index) => (
              <li key={photo.id} className="flex gap-3 rounded-[18px] bg-creme p-3 shadow-karte">
                <Preview photo={photo.photo} label={`Foto ${index + 1}`} />
                <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                  <div className="flex items-center">
                    <span className="flex-1 font-extrabold">Foto {index + 1}</span>
                    {photos.length > 1 && (
                      <>
                        <IconButton label={`Foto ${index + 1} nach oben`} off={index === 0} onClick={() => move(index, -1)}>
                          <UpIcon size={20} />
                        </IconButton>
                        <IconButton label={`Foto ${index + 1} nach unten`} off={index === photos.length - 1} onClick={() => move(index, 1)}>
                          <DownIcon size={20} />
                        </IconButton>
                      </>
                    )}
                    <IconButton label={`Foto ${index + 1} entfernen`} onClick={() => change((all) => all.toSpliced(index, 1))}>
                      <CrossIcon size={16} />
                    </IconButton>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <PickButtons label={`Foto ${index + 1} neu machen`} text="Neu machen" onPick={(file) => change((all) => all.with(index, { id: newKey(), photo: file }))} />
                  </div>
                </div>
              </li>
            ))}
          </ol>
          {pages && photos.length < MAX_PAGES && (
            <div className="mt-4 flex flex-wrap gap-2.5">
              <PickButtons label={photos.length === 0 ? 'Foto hinzufügen' : 'Noch ein Foto hinzufügen'} text={photos.length === 0 ? 'Foto hinzufügen' : 'Noch ein Foto'} look="dark" multiple onPick={add} />
            </div>
          )}
        </div>
      </main>
      {photos.length > 0 && (
        <div className="flex-none bg-creme shadow-[0_-2px_0_var(--color-linie)]">
          <div className="mx-auto max-w-2xl px-seite pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            {error && (
              <div className="mb-2">
                <FormError message={`${error} Deine Fotos bleiben auf dem Handy.`} />
              </div>
            )}
            {busy ? (
              <>
                <p className="mb-1.5 text-[15px]">Ich schicke die Fotos ab …</p>
                <div role="progressbar" aria-label="Hochladen" aria-valuenow={Math.round(share * 100)} className="mb-2.5 h-3 overflow-hidden rounded-full bg-linie">
                  <div className="h-full rounded-full bg-oliv" style={{ width: `${share * 100}%` }} />
                </div>
                <Button look="secondary" onClick={() => sending.current?.abort()}>
                  Abbrechen
                </Button>
              </>
            ) : isAsking ? (
              <div role="alertdialog" aria-label="Rückfrage">
                <p className="mb-2.5 font-extrabold">{photos.length === 1 ? 'Dieses Foto verwerfen? Es ist' : 'Diese Fotos verwerfen? Sie sind'} dann weg.</p>
                <div className="flex gap-2.5">
                  <Button autoFocus className="flex-1" onClick={() => setAsking(false)}>
                    Behalten
                  </Button>
                  <Button
                    look="secondary"
                    className="flex-1"
                    onClick={() => {
                      setAsking(false);
                      change(() => []);
                    }}
                  >
                    Verwerfen
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2.5">
                <Button look="secondary" className="w-auto! flex-none" onClick={() => setAsking(true)}>
                  Verwerfen
                </Button>
                <Button className="min-w-0 flex-1 text-[17px]" onClick={() => void send()}>
                  {error ? 'Noch einmal abschicken' : 'Rezept lesen lassen'}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Preview({ photo, label }: { photo: Blob; label: string }) {
  const [url, setUrl] = useState('');
  // Some formats can be read by the server but not shown here.
  const [isBroken, setBroken] = useState(false);
  useEffect(() => {
    const address = URL.createObjectURL(photo);
    setUrl(address);
    return () => URL.revokeObjectURL(address);
  }, [photo]);
  const look = 'h-32 w-24 flex-none rounded-xl bg-linie';
  if (isBroken || !url) return <div className={look} />;
  return <img src={url} alt={label} onError={() => setBroken(true)} className={`${look} object-cover`} />;
}

function IconButton({ label, off = false, onClick, children }: { label: string; off?: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={off}
      onClick={() => !off && onClick()}
      className="grid size-11 flex-none cursor-pointer touch-manipulation place-items-center text-oliv aria-disabled:cursor-default aria-disabled:opacity-30"
    >
      {children}
    </button>
  );
}
