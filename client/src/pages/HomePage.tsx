import { Link, useSearchParams } from 'react-router';
import curry from '../assets/curry-teller.svg';
import { EmptyState } from '../components/EmptyState.tsx';
import { Logo, SearchIcon } from '../components/icons.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Button, ButtonLink } from '../components/Button.tsx';
import { UpdateNotice } from '../components/Update.tsx';
import { RecipeList } from '../components/RecipeList.tsx';
import type { RecipeSummary } from '../../../shared/recipe.ts';
import { useSession } from '../session.tsx';
import { useLoad } from '../useLoad.ts';

export function HomePage() {
  const { name } = useSession();
  const { data: recipes, error, load } = useLoad<RecipeSummary[]>('/recipes', { isList: true });
  return (
    <>
      <title>Mundwerk</title>
      <header className="relative overflow-hidden rounded-b-[28px] bg-oliv pt-[max(20px,env(safe-area-inset-top))] pb-6.5 text-creme">
        {/* Cut off at the right as in the design, but never further left than the heading ends. */}
        <img
          src={curry}
          alt=""
          className="absolute -top-10 left-[max(248px,calc(100%-142px))] size-67.5 max-w-none"
        />
        <div className="relative mx-auto max-w-2xl px-seite">
          <div className="flex items-center gap-2 font-serif text-[21px]">
            <Logo />
            Mundwerk
          </div>
          <Link
            to="/konto"
            aria-label="Mein Konto"
            className="absolute -top-1.5 right-[max(20px,env(safe-area-inset-right))] grid size-11 place-items-center rounded-full border-2 border-oliv bg-creme text-lg font-extrabold text-oliv"
          >
            {[...name][0]?.toUpperCase()}
          </Link>
          <h1 className="mt-13.5 mb-5 max-w-52.5 text-[35px] leading-[1.08]">Was kochen wir heute?</h1>
          <Link
            to="/suche"
            className="flex min-h-12.5 items-center gap-2.5 rounded-knopf bg-creme px-4 text-braun-leise"
          >
            <span className="text-oliv">
              <SearchIcon size={24} />
            </span>
            Gericht oder Zutat suchen
          </Link>
        </div>
      </header>

      <section className="mx-auto max-w-2xl px-seite pt-5 pb-7">
        <UpdateNotice />
        {!recipes ? (
          <LoadState error={error} onRetry={load} />
        ) : recipes.length > 0 ? (
          <FilteredRecipes recipes={recipes} />
        ) : (
          <EmptyState title="Noch ist der Teller leer" action={<ButtonLink to="/neu">Erstes Rezept aufschreiben</ButtonLink>}>
            Hier stehen bald eure Rezepte, die neuesten zuerst.
          </EmptyState>
        )}
      </section>
    </>
  );
}

/** The categories are part of the address, so that they are still chosen when coming back. */
function FilteredRecipes({ recipes }: { recipes: RecipeSummary[] }) {
  const [parameters, setParameters] = useSearchParams();
  // The most used ones first, they should not need scrolling.
  const counts = new Map<string, number>();
  for (const { tags } of recipes) for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  const all = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || a.localeCompare(b, 'de'));
  // The last recipe of a category may have disappeared meanwhile.
  const chosen = parameters.getAll('kategorie').filter((tag) => counts.has(tag));
  const matching = recipes.filter(({ tags }) => chosen.every((tag) => tags.includes(tag)));
  const choose = (tags: string[]) => setParameters({ kategorie: tags }, { replace: true });

  return (
    <>
      {all.length > 0 && (
        <div
          role="group"
          aria-label="Kategorien"
          className="bleed-seite mb-4 flex gap-2 overflow-x-auto px-seite py-1 [scrollbar-width:none] sm:flex-wrap"
        >
          <Chip label="Alle" pressed={chosen.length === 0} onClick={() => choose([])} />
          {all.map((tag) => {
            const pressed = chosen.includes(tag);
            const next = pressed ? chosen.filter((other) => other !== tag) : [...chosen, tag];
            return <Chip key={tag} label={tag} pressed={pressed} onClick={() => choose(next)} />;
          })}
        </div>
      )}
      <h2 className="mb-3 text-[23px] leading-tight">{chosen.length > 0 ? 'Das passt dazu' : 'Zuletzt dazugekommen'}</h2>
      {matching.length > 0 ? (
        <RecipeList recipes={matching} />
      ) : (
        <EmptyState
          title="Alles auf einmal gibt es noch nicht"
          action={<Button onClick={() => choose([])}>Alle Rezepte zeigen</Button>}
        >
          Kein Rezept passt zu {chosen.join(' und ')}.
        </EmptyState>
      )}
    </>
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
