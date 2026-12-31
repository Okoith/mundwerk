import type { RecipeSummary } from '../../../shared/recipe.ts';
import { ButtonLink } from '../components/Button.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Page } from '../components/Page.tsx';
import { RecipeList } from '../components/RecipeList.tsx';
import { listsPainting } from '../components/Photo.tsx';
import { useLoad } from '../useLoad.ts';

export function FavoritesPage() {
  const { data: recipes, error, load } = useLoad<RecipeSummary[]>('/favorites', { isList: true, isChanging: listsPainting });
  return (
    <Page title="Gemerkt">
      {!recipes ? (
        <LoadState error={error} onRetry={load} />
      ) : recipes.length > 0 ? (
        <RecipeList recipes={recipes} />
      ) : (
        <EmptyState title="Noch nichts gemerkt" action={<ButtonLink to="/">Rezepte ansehen</ButtonLink>}>
          Tippe bei einem Rezept auf das Herz, dann findest du es hier wieder. Das siehst nur du.
        </EmptyState>
      )}
    </Page>
  );
}
