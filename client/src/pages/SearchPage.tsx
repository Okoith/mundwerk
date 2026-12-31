import { useEffect, useRef, useState } from 'react';
import { useNavigationType, useSearchParams } from 'react-router';
import type { RecipeSummary } from '../../../shared/recipe.ts';
import { Button } from '../components/Button.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { CrossIcon, SearchIcon } from '../components/icons.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Page } from '../components/Page.tsx';
import { RecipeList } from '../components/RecipeList.tsx';
import { TagFilter, tagsOf, withTags } from '../components/TagFilter.tsx';
import { listsPainting } from '../components/Photo.tsx';
import { useLoad } from '../useLoad.ts';

/** Nobody types that fast, so not every letter asks the server. */
const PAUSE = 200;

export function SearchPage() {
  const [parameters, setParameters] = useSearchParams();
  const query = parameters.get('q') ?? '';
  const [text, setText] = useState(query);
  const sent = useRef(query);
  const field = useRef<HTMLInputElement>(null);
  const isBack = useNavigationType() === 'POP';
  const { data: recipes, error, load } = useLoad<RecipeSummary[]>('/recipes', { isList: true, isChanging: listsPainting });

  const tags = recipes ? tagsOf(recipes) : [];
  const wanted = parameters.getAll('kategorie');
  // The last recipe of a category may have disappeared meanwhile.
  const chosen = recipes ? wanted.filter((tag) => tags.includes(tag)) : wanted;

  /** The address keeps everything, so that it is still there when coming back. */
  function remember(change: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(parameters);
    change(next);
    setParameters(next, { replace: true });
  }

  const setQuery = (address: URLSearchParams) => {
    sent.current = text.trim();
    if (sent.current) address.set('q', sent.current);
    else address.delete('q');
  };

  const choose = (next: string[]) =>
    remember((address) => {
      // Whoever taps right after typing does not wait for the pause.
      setQuery(address);
      address.delete('kategorie');
      for (const tag of next) address.append('kategorie', tag);
    });

  // A tap on "Suche" in the menu starts again.
  useEffect(() => {
    if (query === sent.current) return;
    sent.current = query;
    setText(query);
  }, [query]);

  useEffect(() => {
    const next = text.trim();
    if (next === query) return;
    const timer = setTimeout(() => remember(setQuery), PAUSE);
    return () => clearTimeout(timer);
  }, [text, query]);

  return (
    <Page title="Suche">
      <div className="relative mb-3">
        <span className="pointer-events-none absolute inset-y-0 left-3.5 grid place-items-center text-oliv">
          <SearchIcon size={24} />
        </span>
        <input
          ref={field}
          type="search"
          aria-label="Gericht oder Zutat suchen"
          placeholder="Gericht oder Zutat"
          autoFocus={!isBack && !query && wanted.length === 0}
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
      <TagFilter tags={tags} chosen={chosen} onChoose={choose} />
      {query ? (
        <TextResults query={query} chosen={chosen} onChoose={choose} />
      ) : chosen.length === 0 ? (
        <p className="text-braun-leise">Such nach Gericht, Zutat oder Person, oder tippe auf eine Kategorie.</p>
      ) : recipes ? (
        <Results recipes={withTags(recipes, chosen)} chosen={chosen} onChoose={choose} />
      ) : (
        <LoadState error={error} onRetry={load} />
      )}
    </Page>
  );
}

interface ChosenProps {
  chosen: string[];
  onChoose(tags: string[]): void;
}

function TextResults({ query, chosen, onChoose }: ChosenProps & { query: string }) {
  const { data: recipes, error, load } = useLoad<RecipeSummary[]>(`/search?q=${encodeURIComponent(query)}`, { isList: true, isChanging: listsPainting });
  // What is still there would belong to an earlier text.
  if (!recipes || error) return <LoadState error={error} onRetry={load} />;
  return <Results recipes={withTags(recipes, chosen)} chosen={chosen} onChoose={onChoose} />;
}

function Results({ recipes, chosen, onChoose }: ChosenProps & { recipes: RecipeSummary[] }) {
  return (
    <>
      <p aria-live="polite" className="mb-3 text-braun-leise">
        {recipes.length === 0 ? 'Keine Treffer' : recipes.length === 1 ? '1 Rezept' : `${recipes.length} Rezepte`}
      </p>
      {recipes.length > 0 ? (
        <RecipeList recipes={recipes} />
      ) : chosen.length > 0 ? (
        <EmptyState title="Nichts gefunden" action={<Button onClick={() => onChoose([])}>In allen Kategorien suchen</Button>}>
          Gesucht wurde nur in {chosen.join(' und ')}.
        </EmptyState>
      ) : (
        <EmptyState title="Nichts gefunden">Versuch es mit weniger Buchstaben oder nur einem Wort.</EmptyState>
      )}
    </>
  );
}
