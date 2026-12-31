import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import type { Recipe } from '../../../shared/recipe.ts';
import { request } from '../api.ts';
import { LoadState } from '../components/LoadState.tsx';
import { Page } from '../components/Page.tsx';
import { useToast } from '../components/Toast.tsx';
import { type Draft, type DraftStore, draftStore, isFinished } from '../editor/draft.ts';
import { COVER, Editor } from '../editor/Editor.tsx';
import { emptyForm, newKey, toForm } from '../editor/form.ts';
import { useSession } from '../session.tsx';
import { useLoad } from '../useLoad.ts';

export function NewRecipePage() {
  const user = useSession();
  const [store] = useState(() => draftStore(user.id, 'neu'));
  const [start] = useState(() => ({ id: newKey(), baseVersion: null, form: emptyForm() }));
  const ready = useSettledDraft(store);
  if (!ready) {
    return (
      <main className="relative min-h-0 flex-1 overflow-y-auto">
        <Page title="Neues Rezept">
          <p className="appear-late text-braun-leise">Einen Moment …</p>
        </Page>
      </main>
    );
  }
  return (
    <Editor
      title="Neues Rezept"
      hint="Nur das Gericht ist Pflicht, der Rest geht auch später."
      start={start}
      store={store}
      exit="/"
      savedText="Gespeichert. Die Familie kann es jetzt nachkochen."
      discardText="Dein neues Rezept verwerfen?"
    />
  );
}

/**
 * The app may have been closed after sending, but before the answer arrived. If that
 * attempt had worked, the draft is finished. Otherwise someone could turn it into
 * another recipe and overwrite the saved one.
 */
function useSettledDraft(store: DraftStore): boolean {
  const toast = useToast();
  const [ready, setReady] = useState(() => !store.load()?.sent.length);
  useEffect(() => {
    const draft = store.load();
    if (ready || !draft) return;
    let left = false;
    request<Recipe>('GET', `/recipes/${draft.id}`)
      .then((recipe) => {
        if (left || !isFinished(draft, recipe)) return;
        store.clear();
        toast(`„${recipe.title}“ war schon gespeichert.`);
      })
      // Not saved, or no network. The draft is needed either way.
      .catch(() => {})
      .finally(() => !left && setReady(true));
    return () => {
      left = true;
    };
  }, []);
  return ready;
}

export function EditRecipePage() {
  const user = useSession();
  const { id = '' } = useParams();
  const { data: recipe, error, load } = useLoad<Recipe>(`/recipes/${id}`);
  if (recipe?.canEdit) return <EditRecipe key={recipe.id} recipe={recipe} />;
  const draft = error ? draftStore(user.id, id).load() : null;
  // No network, or the recipe was deleted. That must not hide what someone has typed.
  if (draft) return <EditRecipe key={`${id}-draft`} draft={draft} />;
  return (
    <main className="relative min-h-0 flex-1 overflow-y-auto">
      <Page title="Rezept bearbeiten" back={{ to: recipe ? `/rezepte/${id}` : '/', label: recipe ? 'Zum Rezept' : 'Start' }}>
        {recipe ? <p>Dieses Rezept kannst du nicht ändern, es ist nicht deins.</p> : <LoadState error={error} onRetry={load} />}
      </Page>
    </main>
  );
}

/** Links from Claude end in "?foto=titelbild" or "?foto=schritt-2". */
function readPhotoPlace(value: string | null): string | undefined {
  if (value === 'titelbild') return COVER;
  const step = /^schritt-([1-9]\d?)$/.exec(value ?? '')?.[1];
  return step && `step-${Number(step) - 1}`;
}

function EditRecipe({ recipe, draft }: { recipe: Recipe; draft?: undefined } | { recipe?: undefined; draft: Draft }) {
  const user = useSession();
  const { id } = useParams();
  const photoPlace = readPhotoPlace(useSearchParams()[0].get('foto'));
  const [store] = useState(() => {
    const drafts = draftStore(user.id, id!);
    const stored = drafts.load();
    if (recipe && stored && isFinished(stored, recipe)) drafts.clear();
    return drafts;
  });
  const [start] = useState(() =>
    recipe ? { id: recipe.id, baseVersion: recipe.updatedAt, form: toForm(recipe) } : { ...draft, form: emptyForm() },
  );
  return (
    <Editor
      title="Rezept bearbeiten"
      hint="Deine Änderungen sehen alle in der Familie."
      start={start}
      store={store}
      exit={recipe ? `/rezepte/${recipe.id}` : '/'}
      savedText="Änderungen gespeichert."
      discardText="Deine Änderungen verwerfen?"
      canDelete={Boolean(recipe)}
      photoPlace={photoPlace}
    />
  );
}
