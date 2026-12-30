import { Link } from 'react-router';
import curry from '../assets/curry-teller.svg';
import { EmptyState } from '../components/EmptyState.tsx';
import { Logo, SearchIcon } from '../components/icons.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { ButtonLink } from '../components/Button.tsx';
import { UpdateNotice } from '../components/Update.tsx';
import { RecipeCard } from '../components/RecipeCard.tsx';
import type { RecipeSummary } from '../../../shared/recipe.ts';
import { useSession } from '../session.tsx';
import { useLoad } from '../useLoad.ts';

export function HomePage() {
  const { name } = useSession();
  const { data: recipes, error, load } = useLoad<RecipeSummary[]>('/recipes');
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

      <section className="mx-auto max-w-2xl px-seite pt-6 pb-7">
        <UpdateNotice />
        <h2 className="mb-3 text-[23px] leading-tight">Zuletzt dazugekommen</h2>
        {!recipes ? (
          <LoadState error={error} onRetry={load} />
        ) : recipes.length > 0 ? (
          <ul className="grid gap-4 sm:grid-cols-2">
            {recipes.map((recipe) => (
              <li key={recipe.id} className="min-w-0">
                <RecipeCard recipe={recipe} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Noch ist der Teller leer" action={<ButtonLink to="/neu">Erstes Rezept aufschreiben</ButtonLink>}>
            Hier stehen bald eure Rezepte, die neuesten zuerst.
          </EmptyState>
        )}
      </section>
    </>
  );
}
