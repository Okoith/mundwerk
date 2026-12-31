import { Link } from 'react-router';
import type { Recipe } from '../../../shared/recipe.ts';
import { useCooking } from '../cooking/store.ts';

export function CookingLink({ recipe, portions }: { recipe: Recipe; portions: number }) {
  const { cooking } = useCooking();
  const step = cooking?.recipe.id === recipe.id ? cooking.step : 0;
  return (
    <Link
      to={`/rezepte/${recipe.id}/kochen?portionen=${portions}`}
      className="mt-4 flex min-h-14.5 items-center justify-center rounded-knopf bg-kuerbis px-4 text-center text-lg font-extrabold text-espresso"
    >
      {step > 0 ? `Weiterkochen bei Schritt ${step + 1}` : 'Kochmodus starten'}
    </Link>
  );
}
