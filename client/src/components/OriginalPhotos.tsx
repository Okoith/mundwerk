import { useEffect, useRef, useState } from 'react';
import type { Recipe } from '../../../shared/recipe.ts';
import { request } from '../api.ts';
import { useAction } from '../useAction.ts';
import { FormError } from './fields.tsx';
import { PhotoViewer } from './PhotoViewer.tsx';
import { useToast } from './Toast.tsx';

/** The page a recipe was read from, if someone kept it. */
export function OriginalPhotos({ recipe, onChange }: { recipe: Recipe; onChange(recipe: Recipe): void }) {
  const { id, originals, canEdit } = recipe;
  const [isAsking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const toast = useToast();
  const dialog = useRef<HTMLDialogElement>(null);
  const [isOpen, setOpen] = useState(false);
  useEffect(() => {
    if (isOpen) dialog.current?.showModal();
  }, [isOpen]);
  // An older answer of the server may still be kept on the phone.
  if (!originals?.length) return null;
  const close = () => {
    setOpen(false);
    setAsking(false);
  };
  const remove = () =>
    void run(async () => {
      onChange(await request<Recipe>('DELETE', `/recipes/${id}/originals`));
      toast('Original gelöscht.');
    });
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 flex min-h-13 w-full cursor-pointer items-center justify-center rounded-knopf border-2 border-oliv px-4 font-extrabold text-oliv"
      >
        Original ansehen
      </button>
      {isOpen && (
        <dialog ref={dialog} aria-label="Original" onClose={close} className="m-0 h-dvh max-h-none w-screen max-w-none bg-espresso p-0 text-creme">
          <div className="flex h-full flex-col pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
            <PhotoViewer photos={originals.map((photo) => `/api/recipes/${id}/originals/${photo}`)}>
              <div className="flex-none px-seite pb-2">
                <FormError message={error} />
                {isAsking ? (
                  <div role="alertdialog" aria-label="Rückfrage" className="flex flex-wrap items-center justify-center gap-2.5">
                    <p className="font-extrabold">Original für alle löschen? Das Rezept bleibt.</p>
                    <button type="button" autoFocus onClick={() => setAsking(false)} className="min-h-11 cursor-pointer rounded-knopf bg-creme px-4 font-extrabold text-oliv">
                      Behalten
                    </button>
                    <button type="button" disabled={busy} onClick={remove} className="min-h-11 cursor-pointer rounded-knopf border-2 border-creme px-4 font-extrabold">
                      Löschen
                    </button>
                  </div>
                ) : (
                  <div className="flex justify-center gap-2.5">
                    <button type="button" autoFocus onClick={() => dialog.current?.close()} className="min-h-11 cursor-pointer rounded-knopf bg-creme px-6 font-extrabold text-oliv">
                      Schließen
                    </button>
                    {canEdit && (
                      <button type="button" onClick={() => setAsking(true)} className="min-h-11 cursor-pointer px-3 font-bold underline">
                        Original löschen
                      </button>
                    )}
                  </div>
                )}
              </div>
            </PhotoViewer>
          </div>
        </dialog>
      )}
    </>
  );
}
