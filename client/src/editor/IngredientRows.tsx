import { UNITS, type Unit } from '../../../shared/amounts.ts';
import { LIMITS } from '../../../shared/recipe.ts';
import { CrossIcon } from '../components/icons.tsx';
import type { IngredientRow } from './form.ts';
import { GrowingText } from './GrowingText.tsx';

interface IngredientRowsProps {
  rows: IngredientRow[];
  onChange(rows: IngredientRow[]): void;
  onRemove(index: number): void;
}

export function IngredientRows({ rows, onChange, onRemove }: IngredientRowsProps) {
  const set = (index: number, part: Partial<IngredientRow>) =>
    onChange(rows.map((row, position) => (position === index ? { ...row, ...part } : row)));

  return (
    <ul className="rounded-[20px] bg-creme px-3 py-1 shadow-karte empty:hidden">
      {rows.map(({ key, amount, unit, name }, index) => (
        <li
          key={key}
          data-field={`ingredient-${index}`}
          // On very narrow phones the name gets a line of its own.
          className="flex items-center gap-1.5 border-b border-linie last:border-b-0 max-[359px]:flex-wrap max-[359px]:pb-2"
        >
          <input
            aria-label={`Menge der Zutat ${index + 1}`}
            inputMode="decimal"
            autoComplete="off"
            maxLength={12}
            placeholder="Menge"
            value={amount}
            onChange={(event) => set(index, { amount: event.target.value })}
            className="h-11 w-15 flex-none max-[359px]:order-2 rounded-[10px] bg-beige px-1 text-center font-extrabold placeholder:font-normal placeholder:text-braun-leise"
          />
          <select
            aria-label={`Einheit der Zutat ${index + 1}`}
            value={unit}
            onChange={(event) => set(index, { unit: event.target.value as Unit })}
            className={`h-11 ${unit.length > 7 ? 'w-26' : 'w-18.5'} flex-none max-[359px]:order-2 max-[359px]:flex-1 rounded-[10px] bg-beige px-1`}
          >
            {UNITS.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
          <GrowingText
            className="my-1.5 flex-1 max-[359px]:mb-0 max-[359px]:basis-[calc(100%-50px)]"
            aria-label={`Zutat ${index + 1}`}
            autoComplete="off"
            enterKeyHint="next"
            maxLength={LIMITS.ingredientName}
            placeholder="Zutat"
            value={name}
            onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
            onChange={(event) => set(index, { name: event.target.value.replace(/\n/g, ' ') })}
          />
          <button
            type="button"
            aria-label={`Zutat ${index + 1} entfernen`}
            onClick={() => onRemove(index)}
            className="-mr-2.5 grid size-11 flex-none cursor-pointer place-items-center text-braun-leise"
          >
            <CrossIcon size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}
