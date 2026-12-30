import type { RecipeSummary } from '../../../shared/recipe.ts';
import { RecipeCard } from './RecipeCard.tsx';

export function RecipeList({ recipes }: { recipes: RecipeSummary[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {recipes.map((recipe) => (
        <li key={recipe.id} className="min-w-0">
          <RecipeCard recipe={recipe} />
        </li>
      ))}
    </ul>
  );
}
