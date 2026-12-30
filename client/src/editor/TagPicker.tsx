import { useState } from 'react';
import { LIMITS, textKey } from '../../../shared/recipe.ts';
import { inputLook } from '../components/fields.tsx';
import { useLoad } from '../useLoad.ts';

// From the design, so that the first recipe already has something to choose from.
const SUGGESTIONS = ['Vegetarisch', 'Schnell', 'Asia', 'Heißluftfritteuse', 'Klassiker'];

export function TagPicker({ selected, onChange }: { selected: string[]; onChange(tags: string[]): void }) {
  // Without an answer the suggestions remain, and the server recognises known names.
  const { data: known = [] } = useLoad<string[]>('/tags');
  const [name, setName] = useState<string>();
  const [created, setCreated] = useState<string[]>([]);

  const all = new Map<string, string>();
  for (const tag of [...known, ...SUGGESTIONS, ...selected, ...created]) {
    if (!all.has(textKey(tag))) all.set(textKey(tag), tag);
  }
  const keys = new Set(selected.map(textKey));

  const toggle = (tag: string) =>
    onChange(keys.has(textKey(tag)) ? selected.filter((other) => textKey(other) !== textKey(tag)) : [...selected, tag]);

  function add() {
    const clean = (name ?? '').trim().replace(/\s+/g, ' ');
    if (clean && !keys.has(textKey(clean))) {
      const tag = all.get(textKey(clean)) ?? clean;
      setCreated([...created, tag]);
      onChange([...selected, tag]);
    }
    setName(undefined);
  }

  return (
    <div role="group" aria-labelledby="kategorien" data-field="tags">
      <p id="kategorien" className="mb-2 text-[15px] font-extrabold">
        Kategorien <span className="font-normal text-braun-leise">(mehrere möglich)</span>
      </p>
      <div className="flex flex-wrap gap-2">
        {[...all.values()].map((tag) => (
          <button
            key={textKey(tag)}
            type="button"
            aria-pressed={keys.has(textKey(tag))}
            onClick={() => toggle(tag)}
            className="min-h-11 min-w-11 cursor-pointer rounded-full border-[1.5px] border-braun-leise bg-creme px-3.5 text-[15px] font-bold wrap-anywhere aria-pressed:border-oliv aria-pressed:bg-oliv aria-pressed:text-creme"
          >
            {tag}
          </button>
        ))}
        {name === undefined && (
          <button
            type="button"
            onClick={() => setName('')}
            className="min-h-11 cursor-pointer rounded-full border-2 border-dashed border-oliv px-3.5 text-[15px] font-extrabold text-oliv"
          >
            + Eigene
          </button>
        )}
      </div>
      {name !== undefined && (
        <div className="mt-2.5 flex gap-2">
          <input
            autoFocus
            aria-label="Neue Kategorie"
            autoComplete="off"
            enterKeyHint="done"
            maxLength={LIMITS.tagName}
            placeholder="z. B. Grillen"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              add();
            }}
            className={`${inputLook} min-w-0 flex-1`}
          />
          <button type="button" onClick={add} className="min-h-13 flex-none cursor-pointer rounded-knopf bg-oliv px-4 font-extrabold text-creme">
            Hinzufügen
          </button>
        </div>
      )}
    </div>
  );
}
