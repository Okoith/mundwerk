import type { Recipe } from '../../../shared/recipe.ts';
import { request } from '../api.ts';
import { useAction } from '../useAction.ts';
import { FormError } from './fields.tsx';
import { PaintingNote } from './Photo.tsx';
import { useToast } from './Toast.tsx';

const look = 'min-h-11 cursor-pointer font-bold text-oliv underline underline-offset-3 disabled:cursor-default disabled:opacity-60';

/** What can be done with the painted picture. Whoever may not change the recipe only sees that it is on its way. */
export function PictureTools({ recipe, onChange }: { recipe: Recipe; onChange(recipe: Recipe): void }) {
  const { busy, error, run } = useAction();
  const toast = useToast();
  const { id, coverImageId, illustrationId, isPainting, illustration } = recipe;
  if (coverImageId) return null;
  if (isPainting || !illustration?.canPaint) return <PaintingNote recipe={recipe} />;

  const change = (method: 'POST' | 'DELETE') =>
    void run(async () => {
      onChange(await request<Recipe>(method, `/recipes/${id}/illustration`));
      if (method === 'DELETE') toast('Bild entfernt.');
    });
  return (
    <div className="mt-1.5">
      <FormError message={error || (illustration.error ? `Das Bild hat nicht geklappt. ${illustration.error}` : '')} />
      <div className="flex flex-wrap gap-x-5">
        <button type="button" disabled={busy} onClick={() => change('POST')} className={look}>
          {illustrationId ? 'Neu malen' : 'Bild malen lassen'}
        </button>
        {illustrationId && (
          <button type="button" disabled={busy} onClick={() => change('DELETE')} className={look}>
            Bild entfernen
          </button>
        )}
      </div>
    </div>
  );
}
