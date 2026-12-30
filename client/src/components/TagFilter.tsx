import { useLayoutEffect, useRef } from 'react';
import type { RecipeSummary } from '../../../shared/recipe.ts';

/** The categories of the recipes, the most used ones first. They should not need scrolling. */
export function tagsOf(recipes: RecipeSummary[]): string[] {
  const counts = new Map<string, number>();
  for (const { tags } of recipes) for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || a.localeCompare(b, 'de'));
}

/** Only what fits all of them counts. */
export const withTags = (recipes: RecipeSummary[], chosen: string[]) =>
  recipes.filter(({ tags }) => chosen.every((tag) => tags.includes(tag)));

interface TagFilterProps {
  tags: string[];
  chosen: string[];
  onChoose(tags: string[]): void;
}

export function TagFilter({ tags, chosen, onChoose }: TagFilterProps) {
  const row = useRef<HTMLDivElement>(null);
  // Whoever comes from a category of a recipe wants to see that it is chosen. Fresh data
  // may change the order, a tap does not.
  const order = tags.join('\n');
  useLayoutEffect(() => {
    const chip = row.current?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!chip || chosen.length === 0) return;
    const { scrollLeft, clientWidth } = row.current!;
    const isVisible = chip.offsetLeft >= scrollLeft && chip.offsetLeft + chip.offsetWidth <= scrollLeft + clientWidth;
    if (!isVisible) row.current!.scrollLeft = chip.offsetLeft - (clientWidth - chip.offsetWidth) / 2;
  }, [order]);

  if (tags.length === 0) return null;
  return (
    <div
      ref={row}
      role="group"
      aria-label="Kategorien"
      className="bleed-seite relative mb-4 flex gap-2 overflow-x-auto px-seite py-1 [scrollbar-width:none] sm:flex-wrap"
    >
      <Chip label="Alle" pressed={chosen.length === 0} onClick={() => onChoose([])} />
      {tags.map((tag) => {
        const pressed = chosen.includes(tag);
        const next = pressed ? chosen.filter((other) => other !== tag) : [...chosen, tag];
        return <Chip key={tag} label={tag} pressed={pressed} onClick={() => onChoose(next)} />;
      })}
    </div>
  );
}

function Chip({ label, pressed, onClick }: { label: string; pressed: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className="min-h-11 flex-none cursor-pointer rounded-full bg-creme px-4.5 font-bold whitespace-nowrap shadow-karte aria-pressed:bg-oliv aria-pressed:text-creme"
    >
      {label}
    </button>
  );
}
