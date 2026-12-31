// What the trials by hand print. Only for the terminal of whoever runs them.
import { formatAmount } from '../../shared/amounts.ts';
import type { Question } from '../../shared/draft.ts';
import type { RecipeContent } from '../../shared/recipe.ts';
import type { Answer } from './claude.ts';

export interface Outcome {
  recipe: RecipeContent;
  questions: Question[];
}

export const costLine = ({ tokens, cost, milliseconds }: Answer) =>
  `\n${tokens.input} Token hinein, ${tokens.output} heraus, ${(cost / 1e6).toFixed(4)} $, ${(milliseconds / 1000).toFixed(1)} s`;

export function printRecipe({ recipe, questions }: Outcome): void {
  console.log(`\nErgebnis: ${recipe.title}, ${recipe.basePortions} Portionen, ${recipe.minutes ?? '?'} Minuten, Kategorien: ${recipe.tags.join(', ') || 'keine'}`);
  if (recipe.description) console.log(`Beschreibung: ${recipe.description}`);
  for (const ingredient of recipe.ingredients) console.log(`  - ${ingredient.amount === null ? '(offen)' : formatAmount(ingredient)} ${ingredient.name}`);
  recipe.steps.forEach(({ text, ingredients }, index) => {
    const needs = ingredients.map((need) => `${recipe.ingredients[need.index]!.name}${need.share === null ? '' : ` ${Math.round(need.share * 100)} %`}`);
    console.log(`  ${index + 1}. ${text}${needs.length > 0 ? ` [${needs.join(', ')}]` : ''}`);
  });
  for (const question of questions) {
    const text = { amounts: () => `Mengen fehlen: ${'names' in question && question.names.join(', ')}`, portions: () => 'Portionen?', title: () => 'Name?', misheard: () => 'heard' in question && `„${question.heard}“ als „${question.understood}“ verstanden`, open: () => 'text' in question && question.text }[question.kind]();
    console.log(`  ? ${text}`);
  }
}
