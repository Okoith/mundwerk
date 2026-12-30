import { useEffect, useRef, useState } from 'react';
import { useNavigationType, useSearchParams } from 'react-router';
import type { RecipeSummary } from '../../../shared/recipe.ts';
import { EmptyState } from '../components/EmptyState.tsx';
import { CrossIcon, SearchIcon } from '../components/icons.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Page } from '../components/Page.tsx';
import { RecipeList } from '../components/RecipeList.tsx';
import { useLoad } from '../useLoad.ts';

/** Nobody types that fast, so not every letter asks the server. */
const PAUSE = 200;

export function SearchPage() {
  const [parameters, setParameters] = useSearchParams();
  const query = parameters.get('q') ?? '';
  const [text, setText] = useState(query);
  const field = useRef<HTMLInputElement>(null);
  const isBack = useNavigationType() === 'POP';

  // The address keeps the text, so that it is still there when coming back.
  useEffect(() => {
    const next = text.trim();
    if (next === query) return;
    const timer = setTimeout(() => setParameters(next ? { q: next } : {}, { replace: true }), PAUSE);
    return () => clearTimeout(timer);
  }, [text, query]);

  return (
    <Page title="Suche">
      <div className="relative mb-5">
        <span className="pointer-events-none absolute inset-y-0 left-3.5 grid place-items-center text-oliv">
          <SearchIcon size={24} />
        </span>
        <input
          ref={field}
          type="search"
          aria-label="Gericht oder Zutat suchen"
          placeholder="Gericht oder Zutat"
          autoFocus={!isBack && !query}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          maxLength={100}
          value={text}
          onChange={(event) => setText(event.target.value)}
          // The results are there already, now the keyboard is only in the way.
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          className="h-13 w-full appearance-none rounded-knopf border-[1.5px] border-braun-leise bg-creme pr-12 pl-12 text-base placeholder:text-braun-leise [&::-webkit-search-cancel-button]:hidden"
        />
        {text && (
          <button
            type="button"
            aria-label="Suche leeren"
            onClick={() => {
              setText('');
              field.current?.focus();
            }}
            className="absolute inset-y-0 right-0 grid w-12 cursor-pointer place-items-center text-braun-leise"
          >
            <CrossIcon size={16} />
          </button>
        )}
      </div>
      {query ? (
        <Results query={query} />
      ) : (
        <p className="text-braun-leise">Such nach Gericht, Zutat, Kategorie oder nach der Person, von der es ist.</p>
      )}
    </Page>
  );
}

function Results({ query }: { query: string }) {
  const { data: recipes, error, load } = useLoad<RecipeSummary[]>(`/search?q=${encodeURIComponent(query)}`, { isList: true });
  // What is still there would belong to an earlier text.
  if (!recipes || error) return <LoadState error={error} onRetry={load} />;
  return (
    <>
      <p aria-live="polite" className="mb-3 text-braun-leise">
        {recipes.length === 0 ? 'Keine Treffer' : recipes.length === 1 ? '1 Rezept' : `${recipes.length} Rezepte`}
      </p>
      {recipes.length > 0 ? (
        <RecipeList recipes={recipes} />
      ) : (
        <EmptyState title="Nichts gefunden">Versuch es mit weniger Buchstaben oder nur einem Wort.</EmptyState>
      )}
    </>
  );
}
