import { Link } from 'react-router';
import { countdown, isRinging, leftOf } from '../../../shared/cooking.ts';
import { changeTimer, cookingPath, overTimers, useCooking } from '../cooking/store.ts';

/** Leads back to the pot from anywhere in the app, and shows which timer needs someone. */
export function CookingBar({ onlyRinging = false }: { onlyRinging?: boolean }) {
  const view = useCooking();
  const { cooking, now } = view;
  if (!cooking || cooking.isClosed) return null;
  const [over] = overTimers(view);
  if (onlyRinging && !(over && isRinging(over, now))) return null;
  const next = cooking.timers.filter(({ endsAt }) => endsAt !== null).sort((a, b) => a.endsAt! - b.endsAt!)[0];
  return (
    <div className="flex flex-none items-center gap-3 bg-oliv-dunkel px-seite py-1.5 text-creme">
      <Link to={cookingPath(cooking)} className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate font-extrabold">{over ? `Schritt ${over.step + 1}: Zeit ist um!` : 'Weiterkochen'}</span>
          <span className="block truncate text-[15px]">{cooking.recipe.title}</span>
        </span>
        {!over && (
          <span className="flex-none font-bold tabular-nums">{next ? `noch ${countdown(leftOf(next, now))}` : `Schritt ${cooking.step + 1}`}</span>
        )}
      </Link>
      {over && (
        <button type="button" onClick={() => changeTimer(over.id, () => undefined)} className="min-h-11 flex-none cursor-pointer rounded-knopf bg-kuerbis px-4 font-extrabold text-espresso">
          Ausschalten
        </button>
      )}
    </div>
  );
}
