import { useState } from 'react';
import easel from '../assets/in-arbeit.svg';
import plate from '../assets/teller.svg';
import type { RecipeSummary } from '../../../shared/recipe.ts';
import { photoUrl } from '../photos.ts';
import { Pill } from './StatusPill.tsx';

interface CoverProps {
  recipe: Pick<RecipeSummary, 'coverImageId' | 'illustrationId' | 'isPainting' | 'title'>;
  /** For lists, where a smaller file is enough. */
  small?: boolean;
  className: string;
}

/** The cover of a recipe, cut to its middle: the photo, else the painted picture, else an empty plate. */
export function Cover({ recipe: { coverImageId, illustrationId, isPainting, title }, small = false, className }: CoverProps) {
  const imageId = coverImageId ?? illustrationId;
  const [broken, setBroken] = useState('');
  const look = `w-full object-cover ${className}`;
  if (!imageId || broken === imageId) return <img src={isPainting && !imageId ? easel : plate} alt="" className={look} />;
  return <img src={photoUrl(imageId, small)} alt={small ? '' : coverImageId ? `Foto von ${title}` : `Gemaltes Bild von ${title}`} loading={small ? 'lazy' : undefined} onError={() => setBroken(imageId)} className={look} />;
}

/** Whether there is something to wait for. A photo hides the painted picture anyway. */
export const showsPainting = ({ coverImageId, isPainting }: Pick<RecipeSummary, 'coverImageId' | 'isPainting'>) => isPainting && !coverImageId;
export const listsPainting = (recipes: RecipeSummary[]) => recipes.some(showsPainting);

export function PaintingNote({ recipe }: { recipe: RecipeSummary }) {
  if (!showsPainting(recipe)) return null;
  return (
    <span className="mt-2.5 inline-flex">
      <Pill look="bg-kuerbis-hell text-espresso">{recipe.illustrationId ? 'Bild wird neu gemalt' : 'Bild wird gerade gemalt'}</Pill>
    </span>
  );
}
