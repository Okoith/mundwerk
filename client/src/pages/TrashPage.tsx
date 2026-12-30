import { useState } from 'react';
import { TRASH_DAYS, type TrashedRecipe } from '../../../shared/recipe.ts';
import { request } from '../api.ts';
import { Button } from '../components/Button.tsx';
import { FormError } from '../components/fields.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Page } from '../components/Page.tsx';
import { RecipeMeta } from '../components/RecipeCard.tsx';
import { useAction } from '../useAction.ts';
import { useLoad } from '../useLoad.ts';

export function TrashPage() {
  const { data: recipes, setData, error: loadError, load } = useLoad<TrashedRecipe[]>('/admin/trash');
  const { busy, error, run } = useAction();
  const [done, setDone] = useState('');

  const restore = ({ id, title }: TrashedRecipe) => {
    setDone('');
    void run(async () => {
      await request('POST', `/admin/trash/${id}/restore`);
      setData((current) => current?.filter((recipe) => recipe.id !== id));
      setDone(`„${title}“ ist wieder für alle da.`);
    });
  };

  return (
    <Page title="Papierkorb" back={{ to: '/verwaltung', label: 'Verwaltung' }}>
      <p className="mb-5 text-braun-leise">
        Gelöschte Rezepte bleiben {TRASH_DAYS} Tage hier. Danach verschwinden sie endgültig.
      </p>
      <p role="status" className="mb-5 rounded-knopf bg-salbei px-4 py-3 wrap-anywhere text-oliv-dunkel empty:hidden">
        {done}
      </p>
      <div className="mb-5 empty:hidden">{error && <FormError message={error} />}</div>
      {!recipes ? (
        <LoadState error={loadError} onRetry={load} />
      ) : recipes.length === 0 ? (
        <p>Der Papierkorb ist leer.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {recipes.map((recipe) => (
            <li key={recipe.id} className="rounded-karte bg-creme p-4.5 shadow-karte">
              <h2 className="text-lg leading-tight wrap-anywhere hyphens-auto">{recipe.title}</h2>
              <p className="mt-1 text-[15px] text-braun-leise wrap-anywhere">
                <RecipeMeta recipe={recipe} />
              </p>
              <p className="mt-1 mb-3 text-[15px] font-bold">
                Noch {recipe.daysLeft} {recipe.daysLeft === 1 ? 'Tag' : 'Tage'}
              </p>
              <Button look="secondary" disabled={busy} aria-label={`${recipe.title} wiederherstellen`} onClick={() => restore(recipe)}>
                Wiederherstellen
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
