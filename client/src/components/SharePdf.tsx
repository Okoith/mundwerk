import { useEffect, useRef, useState } from 'react';
import { pdfFileName } from '../../../shared/pdf.ts';
import type { Recipe } from '../../../shared/recipe.ts';
import { download } from '../api.ts';
import { useAction } from '../useAction.ts';
import { Button } from './Button.tsx';
import { FormError } from './fields.tsx';

/** A phone has a menu for sharing. On a computer saving the file is what people expect. */
const canShare = (file: File) => matchMedia('(pointer: coarse)').matches && Boolean(navigator.canShare?.({ files: [file] }));

/** Belongs to these portions, others need a new one ("key"). */
export function SharePdf({ recipe, portions }: { recipe: Recipe; portions: number }) {
  const [file, setFile] = useState<File>();
  const { busy, error, run } = useAction();

  if (!file) {
    return (
      <div className="mt-7.5 flex flex-col gap-2">
        <Button
          look="secondary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const pdf = await download(`/recipes/${recipe.id}/pdf?portions=${portions}`);
              setFile(new File([pdf], pdfFileName(recipe.title), { type: 'application/pdf' }));
            })
          }
        >
          {busy ? 'PDF wird erstellt …' : 'Als PDF teilen'}
        </Button>
        <FormError message={error} />
      </div>
    );
  }
  return <Ready file={file} />;
}

/** The iPhone only opens its menu for a fresh tap, so there is a second button. */
function Ready({ file }: { file: File }) {
  const [address, setAddress] = useState('');
  const { busy, error, run } = useAction();
  const [isShareable, setShareable] = useState(() => canShare(file));
  const start = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setAddress(url);
    // The button that was tapped is gone.
    start.current?.focus({ preventScroll: true });
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function share() {
    try {
      await navigator.share({ files: [file] });
    } catch (problem) {
      // Closing the menu is no fault.
      if ((problem as Error).name === 'AbortError') return;
      setShareable(false);
      throw new Error('Teilen geht auf diesem Gerät gerade nicht. Du kannst das PDF stattdessen herunterladen.');
    }
  }

  return (
    <div ref={start} tabIndex={-1} role="group" aria-label="PDF" className="mt-7.5 rounded-karte bg-salbei p-4 text-espresso outline-none">
      <p role="status" className="mb-3 font-extrabold">
        Das PDF ist fertig.
      </p>
      <div className="flex flex-col gap-2.5">
        {isShareable ? (
          <Button disabled={busy} onClick={() => void run(share)}>
            Teilen
          </Button>
        ) : (
          <a href={address} download={file.name} className="flex min-h-13 items-center justify-center rounded-knopf bg-kuerbis px-4 py-2 text-center font-extrabold text-espresso">
            Herunterladen
          </a>
        )}
        <FormError message={error} />
      </div>
    </div>
  );
}
