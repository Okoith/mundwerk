import { useEffect, useMemo, useState } from 'react';
import { formatAmount, scale } from '../../../shared/amounts.ts';
import type { Recipe } from '../../../shared/recipe.ts';
import { type StepDetails, type Vocabulary, createVocabulary, describeSteps } from '../../../shared/step-details.ts';
import { loadIngredientList } from '../ingredientList.ts';
import { ClockIcon } from './icons.tsx';

let vocabulary: Vocabulary | undefined;

/** What belongs to each step. Until the list of ingredients is there, or without it, only the times. */
export function useStepDetails({ ingredients, steps }: Recipe): StepDetails[] {
  const [words, setWords] = useState(vocabulary);
  useEffect(() => {
    if (words) return;
    let left = false;
    loadIngredientList()
      .then((list) => {
        vocabulary ??= createVocabulary(list);
        if (!left) setWords(vocabulary);
      })
      // A help that is missing is no reason for an error message.
      .catch(() => {});
    return () => {
      left = true;
    };
  }, [words]);
  return useMemo(() => describeSteps(ingredients, steps, words), [ingredients, steps, words]);
}

/** What a step needs, with the amounts for the chosen portions as far as they are known. */
export function neededFor({ ingredients }: StepDetails, recipe: Recipe, portions: number): { index: number; amount: string; name: string }[] {
  return ingredients.map(({ index, showAmount, share }) => {
    const ingredient = recipe.ingredients[index]!;
    const hasAmount = showAmount && ingredient.amount !== null;
    return { index, name: ingredient.name, amount: hasAmount ? formatAmount(scale(ingredient, recipe.basePortions, portions, share)) : '' };
  });
}

interface StepExtrasProps {
  label: string;
  details: StepDetails;
  recipe: Recipe;
  portions: number;
}

/** Ingredients and times below a step. */
export function StepExtras({ label, details, recipe, portions }: StepExtrasProps) {
  const { ingredients, durations } = details;
  if (ingredients.length === 0 && durations.length === 0) return null;
  const look = 'flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[15px] leading-snug';
  return (
    <ul aria-label={label} className="mt-2.5 flex flex-wrap gap-1.5">
      {neededFor(details, recipe, portions).map(({ index, amount, name }) => (
        <li key={index} className={`${look} bg-creme`}>
          <span className="min-w-0 wrap-anywhere hyphens-auto">
            {amount && <b className="font-extrabold">{amount} </b>}
            {name}
          </span>
        </li>
      ))}
      {durations.map(({ text }) => (
        <li key={text} className={`${look} bg-kuerbis-hell font-bold text-espresso`}>
          <ClockIcon size={16} />
          {text}
        </li>
      ))}
    </ul>
  );
}
