import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatAmount, scale } from '../../../shared/amounts.ts';
import type { Recipe } from '../../../shared/recipe.ts';
import { OriginalPhotos } from '../components/OriginalPhotos.tsx';
import { FavoriteButton } from '../components/FavoriteButton.tsx';
import { BackIcon } from '../components/icons.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Cover, showsPainting } from '../components/Photo.tsx';
import { Page } from '../components/Page.tsx';
import { PictureTools } from '../components/PictureTools.tsx';
import { PortionStepper } from '../components/PortionStepper.tsx';
import { RecipeMeta } from '../components/RecipeCard.tsx';
import { SharePdf } from '../components/SharePdf.tsx';
import { ShoppingButton } from '../components/ShoppingButton.tsx';
import { CookingLink } from '../components/CookingLink.tsx';
import { useWayBack } from '../history.ts';
import { StepExtras, useStepDetails } from '../components/StepExtras.tsx';
import { photoUrl } from '../photos.ts';
import { useLoad } from '../useLoad.ts';

export function RecipePage() {
  const { id } = useParams();
  const { data: recipe, setData, error, load } = useLoad<Recipe>(`/recipes/${id}`, { isChanging: showsPainting });
  if (recipe) return <RecipeView key={recipe.id} recipe={recipe} onChange={setData} />;
  return (
    <Page title="Rezept" back={{ to: '/', label: 'Start' }}>
      <LoadState error={error} onRetry={load} />
    </Page>
  );
}

function RecipeView({ recipe, onChange }: { recipe: Recipe; onChange(recipe: Recipe): void }) {
  const { title, description, basePortions, tags, ingredients, steps } = recipe;
  const details = useStepDetails(recipe);
  const [portions, setPortions] = useState(basePortions);
  const { label, goBack } = useWayBack();
  return (
    <>
      <title>{`${title} · Mundwerk`}</title>
      <div className="relative">
        <Cover recipe={recipe} className="h-[min(300px,50dvh)]" />
        <Link
          to="/"
          aria-label={label}
          onClick={(event) => {
            if (!goBack) return;
            event.preventDefault();
            goBack();
          }}
          className="absolute top-[max(16px,env(safe-area-inset-top))] left-[max(16px,env(safe-area-inset-left))] grid size-11.5 place-items-center rounded-full bg-creme"
        >
          <BackIcon size={22} />
        </Link>
        <FavoriteButton recipeId={recipe.id} initial={recipe.isFavorite} />
      </div>
      <article className="relative -mt-6.5 rounded-t-[28px] bg-beige">
        <div className="mx-auto max-w-2xl px-seite pt-6.5 pb-8.5">
          <h1 className="text-[31px] leading-[1.1] wrap-anywhere hyphens-auto">{title}</h1>
          <p className="mt-2 text-braun-leise wrap-anywhere">
            <RecipeMeta recipe={recipe} />
          </p>
          <PictureTools recipe={recipe} onChange={onChange} />
          {description && <p className="mt-3 whitespace-pre-line wrap-anywhere hyphens-auto">{description}</p>}
          {tags.length > 0 && (
            <ul aria-label="Kategorien" className="mt-3 flex flex-wrap gap-2">
              {tags.map((tag) => (
                <li key={tag}>
                  <Link
                    to={`/suche?${new URLSearchParams({ kategorie: tag })}`}
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-salbei px-4 text-[15px] font-bold wrap-anywhere text-oliv-dunkel"
                  >
                    {tag}
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {ingredients.length > 0 && (
            <section className="mt-6 rounded-karte bg-creme px-4.5 max-[359px]:px-3 pt-4.5 pb-2 shadow-karte">
              <div className="flex items-center justify-between gap-1">
                <h2 className="text-[22px]">Zutaten</h2>
                <PortionStepper value={portions} onChange={setPortions}>
                  <span className="block min-w-18.5 text-[15px] max-[359px]:min-w-17 max-[359px]:text-sm leading-tight">{portions}</span>
                  <span className="block text-[15px] leading-tight max-[359px]:text-sm">{portions === 1 ? 'Portion' : 'Portionen'}</span>
                </PortionStepper>
              </div>
              <ul className="mt-2.5">
                {ingredients.map((ingredient, index) => (
                  <li key={index} className="flex min-h-11.5 items-center gap-3 border-t border-linie py-1.5">
                    <span className="w-[86px] flex-none font-extrabold wrap-anywhere">
                      {formatAmount(scale(ingredient, basePortions, portions))}
                    </span>
                    <span className="min-w-0 flex-1 wrap-anywhere hyphens-auto">{ingredient.name}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {steps.length > 0 && <CookingLink recipe={recipe} portions={portions} />}
          <ShoppingButton recipe={recipe} portions={portions} />

          {steps.length > 0 && (
            <section>
              <h2 className="mt-7 mb-3.5 text-[22px]">So geht’s</h2>
              <ol className="flex flex-col gap-4.5">
                {steps.map(({ text, imageId }, index) => (
                  <li key={index}>
                    {imageId && (
                      <img
                        src={photoUrl(imageId)}
                        alt={`Foto zu Schritt ${index + 1}`}
                        loading="lazy"
                        className="mb-3 h-47.5 w-full rounded-[20px] bg-linie object-cover"
                      />
                    )}
                    <div className="flex gap-3.5">
                      <span className="grid size-9 flex-none place-items-center rounded-full bg-kuerbis font-serif text-lg text-espresso">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1 pt-1">
                        <p className="text-[17px] whitespace-pre-line wrap-anywhere hyphens-auto">{text}</p>
                        <StepExtras
                          label={`Zutaten und Zeiten zu Schritt ${index + 1}`}
                          details={details[index]!}
                          recipe={recipe}
                          portions={portions}
                        />
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <SharePdf key={portions} recipe={recipe} portions={portions} />
          <OriginalPhotos recipe={recipe} onChange={onChange} />
          {recipe.canEdit && (
            <Link
              to={`/rezepte/${recipe.id}/bearbeiten`}
              className="mt-3 flex min-h-13 items-center justify-center rounded-knopf border-2 border-oliv px-4 font-extrabold text-oliv"
            >
              Rezept bearbeiten
            </Link>
          )}
        </div>
      </article>
    </>
  );
}
