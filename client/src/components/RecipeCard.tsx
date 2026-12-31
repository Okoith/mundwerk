import { Link } from 'react-router';
import type { RecipeSummary } from '../../../shared/recipe.ts';
import { useSession } from '../session.tsx';
import { Cover, PaintingNote } from './Photo.tsx';

/** "Von dir · 45 Minuten" */
export function RecipeMeta({ recipe }: { recipe: RecipeSummary }) {
  const { id } = useSession();
  const { author, minutes } = recipe;
  const source = author.id === id ? 'dir' : author.name;
  return (
    <>
      Von {source}
      {minutes !== null && ` · ${minutes} ${minutes === 1 ? 'Minute' : 'Minuten'}`}
    </>
  );
}

export function RecipeCard({ recipe }: { recipe: RecipeSummary }) {
  return (
    <Link to={`/rezepte/${recipe.id}`} className="block rounded-karte bg-creme p-2 pb-4 shadow-karte">
      <Cover small recipe={recipe} className="h-43 rounded-knopf" />
      <span className="block px-2.5 pt-3">
        <span className="block font-serif text-[21px] leading-tight wrap-anywhere hyphens-auto">{recipe.title}</span>
        <span className="mt-1.5 block text-braun-leise wrap-anywhere">
          <RecipeMeta recipe={recipe} />
        </span>
        <PaintingNote recipe={recipe} />
      </span>
    </Link>
  );
}
