import { Link, useSearchParams } from 'react-router';
import curry from '../assets/curry-teller.svg';
import { EmptyState } from '../components/EmptyState.tsx';
import { Logo, SearchIcon } from '../components/icons.tsx';
import { NewsDot } from '../components/NewsDot.tsx';
import { OpenDrafts } from '../components/OpenDrafts.tsx';
import { Invitations } from '../components/Invitations.tsx';
import { InstallCard } from '../components/InstallCard.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Button, ButtonLink } from '../components/Button.tsx';
import { UpdateNotice } from '../components/Update.tsx';
import { RecipeList } from '../components/RecipeList.tsx';
import type { RecipeSummary } from '../../../shared/recipe.ts';
import { TagFilter, tagsOf, withTags } from '../components/TagFilter.tsx';
import { listsPainting } from '../components/Photo.tsx';
import { hasNews } from '../news.ts';
import { useSession } from '../session.tsx';
import { useLoad } from '../useLoad.ts';

export function HomePage() {
  const { id, name } = useSession();
  const { data: recipes, error, load } = useLoad<RecipeSummary[]>('/recipes', { isList: true, isChanging: listsPainting });
  const isNew = hasNews(id);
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
            aria-label={isNew ? 'Mein Konto, es gibt Neues' : 'Mein Konto'}
            className="absolute -top-1.5 right-[max(20px,env(safe-area-inset-right))] grid size-11 place-items-center rounded-full border-2 border-oliv bg-creme text-lg font-extrabold text-oliv"
          >
            {[...name][0]?.toUpperCase()}
            {isNew && <NewsDot className="absolute -top-1 -right-1" />}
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
        <Invitations />
        <InstallCard />
        <OpenDrafts />
        {!recipes ? (
          <LoadState error={error} onRetry={load} />
        ) : recipes.length > 0 ? (
          <FilteredRecipes recipes={recipes} />
        ) : (
          <EmptyState title="Noch ist der Teller leer" action={<ButtonLink to="/neu">Erstes Rezept erzählen</ButtonLink>}>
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
  const all = tagsOf(recipes);
  // The last recipe of a category may have disappeared meanwhile.
  const chosen = parameters.getAll('kategorie').filter((tag) => all.includes(tag));
  const matching = withTags(recipes, chosen);
  const choose = (tags: string[]) => setParameters({ kategorie: tags }, { replace: true });

  return (
    <>
      <TagFilter tags={all} chosen={chosen} onChoose={choose} />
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
