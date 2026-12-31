import { useEffect } from 'react';
import { formatAmount } from '../../../shared/amounts.ts';
import type { TidyJob } from '../../../shared/draft.ts';
import { type Ingredient, type RecipeContent, sameContent } from '../../../shared/recipe.ts';
import { ApiError } from '../api.ts';
import { Button } from '../components/Button.tsx';
import { usePolling } from '../usePolling.ts';

interface TidyProps {
  id: string;
  /** What is in the editor right now, or null if it cannot be read. */
  current: RecipeContent | null;
  onReady(): void;
  onAccept(recipe: RecipeContent): void;
  /** Rejected, given up, or no longer wanted. */
  onDrop(): void;
  onAgain(): void;
}

/** One request to tidy up, from waiting to the proposal. */
export function Tidy({ id, current, onReady, onAccept, onDrop, onAgain }: TidyProps) {
  const { data: job, error } = usePolling<TidyJob>(`/tidy/${id}`, 1500, ({ status }) => status === 'waiting');
  const isDone = job !== undefined && job.status !== 'waiting';
  useEffect(() => {
    if (isDone) onReady();
  }, [isDone]);

  const problem = error instanceof ApiError ? error.message : job?.status === 'failed' ? job.error : null;
  if (problem) {
    return (
      <Card>
        <p role="alert" className="font-bold">
          {problem}
        </p>
        <div className="mt-3 flex flex-wrap gap-2.5 *:flex-auto">
          <Button look="secondary" className="w-auto!" onClick={onDrop}>
            Lass gut sein
          </Button>
          <Button className="w-auto!" onClick={onAgain}>
            Noch einmal
          </Button>
        </div>
      </Card>
    );
  }
  if (!job?.result) {
    return (
      <Card>
        <p role="status" className="font-extrabold">
          Claude räumt auf …
        </p>
        <p className="mt-1 text-[15px] text-braun-leise">
          {error ? 'Gerade keine Verbindung. Ich versuche es weiter.' : 'Du kannst weiterschreiben oder die App schließen.'}
        </p>
        <div role="progressbar" aria-label="Aufräumen" className="mt-3 h-3 overflow-hidden rounded-full bg-linie">
          <div className="progress-unknown h-full w-1/3 rounded-full bg-kuerbis" />
        </div>
        <button type="button" onClick={onDrop} className="mt-1.5 min-h-11 cursor-pointer font-bold text-oliv underline">
          Abbrechen
        </button>
      </Card>
    );
  }
  if (!current || !sameContent(job.input, current)) {
    return (
      <Card>
        <p className="font-extrabold">Der Vorschlag passt nicht mehr</p>
        <p className="mt-1 text-[15px] text-braun-leise">Du hast inzwischen weitergeschrieben. Deine Änderungen sind noch da.</p>
        <div className="mt-3 flex flex-wrap gap-2.5 *:flex-auto">
          <Button look="secondary" className="w-auto!" onClick={onDrop}>
            Verwerfen
          </Button>
          <Button className="w-auto!" onClick={onAgain}>
            Noch einmal aufräumen
          </Button>
        </div>
      </Card>
    );
  }
  const { input, result } = job;
  if (sameContent(input, result)) {
    return (
      <Card>
        <p className="font-extrabold">Hier ist schon alles aufgeräumt.</p>
        <Button look="secondary" className="mt-3" onClick={onDrop}>
          Alles klar
        </Button>
      </Card>
    );
  }
  return (
    <Card>
      <h3 className="font-serif text-xl">Das würde sich ändern</h3>
      <p className="mt-1 text-[15px] text-braun-leise">Gespeichert wird erst, wenn du auf „Speichern“ tippst.</p>
      <Changes before={input} after={result} />
      <div className="mt-4 flex flex-wrap gap-2.5 *:flex-auto">
        <Button look="secondary" className="w-auto!" onClick={onDrop}>
          Verwerfen
        </Button>
        <Button className="w-auto!" onClick={() => onAccept(result)}>
          Übernehmen
        </Button>
      </div>
    </Card>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-karte bg-creme p-4.5 shadow-karte">{children}</div>;
}

const line = (ingredient: Ingredient) => (ingredient.amount === null ? ingredient.name : `${formatAmount(ingredient)} ${ingredient.name}`);

function Changes({ before, after }: { before: RecipeContent; after: RecipeContent }) {
  const needs = (recipe: RecipeContent) => JSON.stringify(recipe.steps.map((step) => step.ingredients.map(({ index }) => recipe.ingredients[index]!.name)));
  return (
    <div className="mt-3 flex flex-col gap-3.5">
      <Group title="Gericht" before={[before.title]} after={[after.title]} />
      <Group title="Beschreibung" before={[before.description]} after={[after.description]} />
      <Group title="Dauer" before={[minutesText(before.minutes)]} after={[minutesText(after.minutes)]} />
      <Group title="Zutaten" before={before.ingredients.map(line)} after={after.ingredients.map(line)} />
      <Group title="Schritte" before={before.steps.map(({ text }) => text)} after={after.steps.map(({ text }) => text)} />
      {needs(before) !== needs(after) && <p className="text-[15px]">Bei den Schritten steht dann, welche Zutaten sie brauchen.</p>}
    </div>
  );
}

const minutesText = (minutes: number | null) => (minutes === null ? '' : `${minutes} Minuten`);

/** Only what differs. Lines that stay as they are would hide it. */
function Group({ title, before, after }: { title: string; before: string[]; after: string[] }) {
  const gone = before.filter((text) => text && !after.includes(text));
  const added = after.filter((text) => text && !before.includes(text));
  if (gone.length === 0 && added.length === 0) return null;
  return (
    <section>
      <h4 className="font-sans text-[15px] font-bold">{title}</h4>
      <ul className="mt-1 flex flex-col gap-1">
        {gone.map((text) => (
          <li key={text} className="whitespace-pre-line wrap-anywhere text-braun-leise line-through">
            <span className="sr-only">Bisher: </span>
            {text}
          </li>
        ))}
        {added.map((text) => (
          <li key={text} className="rounded-xl bg-salbei px-3 py-1.5 whitespace-pre-line wrap-anywhere text-oliv-dunkel">
            <span className="sr-only">Neu: </span>
            {text}
          </li>
        ))}
      </ul>
    </section>
  );
}
