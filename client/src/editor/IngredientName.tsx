import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { LIMITS } from '../../../shared/recipe.ts';
import { leadingAmount } from '../../../shared/shopping.ts';
import { GrowingText } from '../components/GrowingText.tsx';
import { suggestIngredients } from './ingredients.ts';
import type { Suggestion } from './suggestions.ts';

interface IngredientNameProps {
  label: string;
  value: string;
  onChange(name: string): void;
  className: string;
  placeholder?: string;
  maxLength?: number;
  /** "2 l Mil" also finds something, and the "2 l" stays. */
  startsWithAmount?: boolean;
  /** Enter without choosing a suggestion. */
  onEnter?(): void;
}

/**
 * Free text with suggestions below. Nothing is ever replaced without a tap. The browser's
 * own "datalist" looks different everywhere and cannot find synonyms. The list belongs
 * to the next element around it that is positioned.
 */
export function IngredientName({ label, value, onChange, className, placeholder = 'Zutat', maxLength = LIMITS.ingredientName, startsWithAmount = false, onEnter }: IngredientNameProps) {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  /** The text someone is typing right now. Texts from before need no suggestions. */
  const [typed, setTyped] = useState<string>();
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);
  const isOpen = typed !== undefined && suggestions.length > 0;

  useEffect(() => {
    setActive(-1);
    if (typed === undefined) return setSuggestions([]);
    let outdated = false;
    void suggestIngredients(typed.slice(startsWithAmount ? leadingAmount(typed).length : 0)).then((found) => !outdated && setSuggestions(found));
    return () => {
      outdated = true;
    };
  }, [typed, startsWithAmount]);

  // The keyboard and the bar at the bottom would cover it.
  useEffect(() => {
    if (isOpen) list.current?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, suggestions.length]);

  function choose({ name }: Suggestion) {
    onChange((startsWithAmount ? leadingAmount(value) : '') + name);
    setTyped(undefined);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (isOpen && suggestions[active]) choose(suggestions[active]);
      else {
        setTyped(undefined);
        onEnter?.();
      }
    } else if (isOpen && event.key === 'Escape') {
      setTyped(undefined);
    } else if (isOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      // One place more than there are suggestions: none of them.
      setActive((current) => ((current + 1 + step + suggestions.length + 1) % (suggestions.length + 1)) - 1);
    }
  }

  return (
    <>
      <GrowingText
        className={className}
        aria-label={label}
        aria-autocomplete="list"
        aria-controls={isOpen ? id : undefined}
        aria-activedescendant={isOpen && active >= 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        enterKeyHint={onEnter ? 'done' : 'next'}
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        onKeyDown={onKeyDown}
        onBlur={() => setTyped(undefined)}
        onChange={(event) => {
          const name = event.target.value.replace(/\n/g, ' ');
          onChange(name);
          setTyped(name);
        }}
      />
      {isOpen && (
        <ul
          ref={list}
          id={id}
          role="listbox"
          aria-label={`Vorschläge für ${label}`}
          className="absolute inset-x-0 top-full z-10 scroll-mb-3 overflow-hidden rounded-knopf border-[1.5px] border-braun-leise bg-creme shadow-karte"
        >
          {suggestions.map((suggestion, index) => (
            <li
              key={suggestion.name}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === active}
              // Otherwise the field loses the focus and the keyboard folds away.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(suggestion)}
              className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-2 border-b border-linie px-3.5 py-1.5 font-bold wrap-anywhere last:border-b-0 aria-selected:bg-salbei"
            >
              {suggestion.name}
              {suggestion.synonym && <span className="text-[15px] font-normal text-braun-leise">{suggestion.synonym}</span>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
