import { Link } from 'react-router';
import type { Recipe } from '../../../shared/recipe.ts';
import { putRecipe, useShopping } from '../shopping/list.ts';
import { useAction } from '../useAction.ts';
import { Button } from './Button.tsx';
import { FormError } from './fields.tsx';
import { portionsText } from './PortionStepper.tsx';
import { useToast } from './Toast.tsx';

/** Puts a recipe on the shopping list, or changes how much of it. */
export function ShoppingButton({ recipe, portions }: { recipe: Recipe; portions: number }) {
  const { state } = useShopping();
  const { busy, error, run } = useAction();
  const toast = useToast();
  if (recipe.ingredients.length === 0) return null;
  const listed = state?.recipes.find(({ id }) => id === recipe.id);
  if (listed?.portions === portions) {
    return (
      <Link to="/einkauf" className="mt-4 flex min-h-13 items-center justify-center rounded-knopf bg-salbei px-4 py-2 text-center font-bold text-oliv-dunkel">
        Steht auf deiner Einkaufsliste
      </Link>
    );
  }
  return (
    <div className="mt-4 flex flex-col gap-2">
      <Button
        look="secondary"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            await putRecipe(recipe.id, portions);
            toast(listed ? `Auf der Einkaufsliste sind es jetzt ${portionsText(portions)}.` : 'Steht auf deiner Einkaufsliste.');
          })
        }
      >
        {listed ? `Einkaufsliste auf ${portionsText(portions)} ändern` : 'Auf die Einkaufsliste'}
      </Button>
      <FormError message={error} />
    </div>
  );
}
