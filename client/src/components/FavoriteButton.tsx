import { useState } from 'react';
import { request } from '../api.ts';
import { HeartIcon } from './icons.tsx';
import { useToast } from './Toast.tsx';

/** Reacts at once and takes it back if the server did not get it. */
export function FavoriteButton({ recipeId, initial }: { recipeId: string; initial: boolean }) {
  const [marked, setMarked] = useState(initial);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function toggle() {
    if (busy) return;
    const next = !marked;
    setBusy(true);
    setMarked(next);
    try {
      await request(next ? 'PUT' : 'DELETE', `/favorites/${recipeId}`);
    } catch (reason) {
      setMarked(!next);
      toast((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      aria-label="Merken"
      aria-pressed={marked}
      onClick={() => void toggle()}
      className="absolute top-[max(16px,env(safe-area-inset-top))] right-[max(16px,env(safe-area-inset-right))] grid size-11.5 cursor-pointer place-items-center rounded-full bg-creme text-rot aria-pressed:[&_path]:fill-current"
    >
      <HeartIcon size={24} />
    </button>
  );
}
