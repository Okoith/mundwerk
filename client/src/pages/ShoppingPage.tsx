import { type FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { formatAmounts } from '../../../shared/amounts.ts';
import { SHOPPING_LIMITS, type ShoppingLine, type ShoppingRecipe, nameList } from '../../../shared/shopping.ts';
import { Button, ButtonLink } from '../components/Button.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { CheckIcon, CrossIcon, PeopleIcon } from '../components/icons.tsx';
import { Invitations } from '../components/Invitations.tsx';
import { FormError } from '../components/fields.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Page } from '../components/Page.tsx';
import { Cover } from '../components/Photo.tsx';
import { portionsText } from '../components/PortionStepper.tsx';
import { useToast } from '../components/Toast.tsx';
import { IngredientName } from '../editor/IngredientName.tsx';
import { addItem, clearList, lookAgain, onDropped, removeItem, removeRecipe, setOnScreen, synchronise, toggle, useShopping } from '../shopping/list.ts';
import { StillList } from '../shopping/StillList.tsx';
import { useAction } from '../useAction.ts';

/** So that two people in the shop see what the other one has. */
const LOOK_EVERY = 5000;

export function ShoppingPage() {
  const { state, lines, open, pending, error } = useShopping();
  const toast = useToast();
  // The other phone may have been busy meanwhile.
  useEffect(() => {
    setOnScreen(true);
    void synchronise();
    return () => setOnScreen(false);
  }, []);
  useEffect(() => onDropped((count) => toast(`${count === 1 ? 'Ein Eintrag passte' : `${count} Einträge passten`} nicht mehr auf die Liste.`)), [toast]);
  const isShared = (state?.sharing?.members.length ?? 0) > 0;
  useEffect(() => {
    if (!isShared) return;
    const timer = setInterval(() => !document.hidden && void lookAgain(), LOOK_EVERY);
    return () => clearInterval(timer);
  }, [isShared]);

  if (!state || !lines) {
    return (
      <Page title="Einkaufsliste">
        <LoadState error={error} onRetry={synchronise} />
      </Page>
    );
  }
  const isEmpty = lines.length === 0 && state.recipes.length === 0;
  const todo = lines.filter(({ isDone }) => !isDone);
  const done = lines.filter(({ isDone }) => isDone);
  const others = state.sharing?.members ?? [];
  const what = state.items.length > 0 ? 'Einträgen' : 'Zutaten';
  return (
    <Page title="Einkaufsliste">
      <StillList>
        <Link
          to="/einkauf/gemeinsam"
          className="-mt-3 mb-1 inline-flex min-h-11 items-center gap-2 font-bold text-oliv"
        >
          <PeopleIcon size={22} />
          <span className="min-w-0 wrap-anywhere underline underline-offset-3">{others.length > 0 ? `Gemeinsam mit ${nameList(others)}` : 'Gemeinsam einkaufen'}</span>
        </Link>
        <p role="status" className="mb-4 text-braun-leise">
          {lines.length > 0 && (open > 0 ? `Noch ${open} von ${lines.length} ${what} offen` : 'Alles erledigt')}
          {pending > 0 && error && <span className="block">Gerade ohne Netz. Deine Änderungen sind auf diesem Handy gespeichert.</span>}
        </p>
        <Invitations />
        <AddItem />
        {isEmpty ? (
          <EmptyState title="Noch steht nichts drauf" action={<ButtonLink to="/">Rezepte ansehen</ButtonLink>}>
            Tippe in einem Rezept auf „Auf die Einkaufsliste“ oder schreib oben etwas auf.
          </EmptyState>
        ) : (
          <>
            {state.recipes.length > 0 && (
              <ul aria-label="Rezepte auf der Liste" className="mb-5 flex flex-col gap-2.5">
                {state.recipes.map((recipe) => (
                  <RecipeRow key={recipe.id} recipe={recipe} />
                ))}
              </ul>
            )}
            {departmentsOf(todo).map(([department, entries]) => (
              <Lines key={department} title={department} lines={entries} />
            ))}
            {done.length > 0 && <Lines title="Erledigt" lines={done} />}
            <ClearList others={others} />
          </>
        )}
      </StillList>
    </Page>
  );
}

function departmentsOf(lines: ShoppingLine[]): [string, ShoppingLine[]][] {
  const departments = new Map<string, ShoppingLine[]>();
  for (const line of lines) departments.set(line.department, [...(departments.get(line.department) ?? []), line]);
  return [...departments];
}

function AddItem() {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  function add() {
    const wrong = addItem(text);
    setProblem(wrong);
    if (!wrong) setText('');
  }
  return (
    <form
      noValidate
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        add();
      }}
      className="mb-5"
    >
      <div className="relative flex items-stretch gap-2">
        <IngredientName
          label="Eigener Eintrag"
          placeholder="Was brauchst du noch?"
          maxLength={SHOPPING_LIMITS.itemLength}
          startsWithAmount
          value={text}
          onChange={(value) => {
            setText(value);
            setProblem('');
          }}
          onEnter={add}
          className="min-w-0 flex-1 rounded-knopf border-[1.5px] border-braun-leise bg-creme px-3 content-center text-base"
        />
        <button type="submit" className="min-h-12.5 flex-none cursor-pointer rounded-knopf bg-oliv px-4 font-extrabold text-creme">
          Dazu
        </button>
      </div>
      {problem && (
        <div className="mt-2">
          <FormError message={problem} />
        </div>
      )}
    </form>
  );
}

function RecipeRow({ recipe }: { recipe: ShoppingRecipe }) {
  const { busy, error, run } = useAction();
  return (
    <li className="rounded-karte bg-salbei p-1.5 text-espresso">
      <div className="flex items-center gap-3">
        <div className="w-15 flex-none">
          <Cover small recipe={recipe} className="h-13.5 rounded-knopf" />
        </div>
        <p className="min-w-0 flex-1 leading-snug">
          <span className="block font-extrabold wrap-anywhere hyphens-auto">{recipe.title}</span>
          <span className="block text-[15px]">{portionsText(recipe.portions)}</span>
        </p>
        <button
          type="button"
          disabled={busy}
          aria-label={`${recipe.title} von der Liste nehmen`}
          onClick={() => void run(() => removeRecipe(recipe.id))}
          className="grid size-11 flex-none cursor-pointer place-items-center text-oliv-dunkel disabled:opacity-60"
        >
          <CrossIcon size={18} />
        </button>
      </div>
      {error && (
        <div className="p-1.5">
          <FormError message={error} />
        </div>
      )}
    </li>
  );
}

function Lines({ title, lines }: { title: string; lines: ShoppingLine[] }) {
  return (
    <section className="mb-4.5">
      <h2 className="mb-1.5 font-sans text-[15px] font-extrabold text-braun-leise">{title}</h2>
      <ul aria-label={title} className="rounded-karte bg-creme px-4.5 shadow-karte max-[359px]:px-3">
        {lines.map((line) => (
          <li key={line.key} className="flex items-center border-t border-linie first:border-t-0">
            <label className="relative flex min-h-14 min-w-0 flex-1 items-center gap-3.5 rounded-md py-2 has-focus-visible:outline-3 has-focus-visible:outline-kuerbis">
              <input type="checkbox" checked={line.isDone} onChange={() => toggle(line)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
              <span
                aria-hidden="true"
                className={`grid size-7.5 flex-none place-items-center rounded-lg border-[2.5px] border-oliv ${line.isDone ? 'bg-oliv text-creme' : ''}`}
              >
                {line.isDone && <CheckIcon size={20} />}
              </span>
              <span className="min-w-0 flex-1 wrap-anywhere hyphens-auto">
                <span className={line.isDone ? 'text-braun-leise line-through' : ''}>{line.name}</span>
                {line.doneBy && <span className="block text-[13px] leading-snug text-braun-leise">{line.doneBy}</span>}
              </span>
              {line.amounts && (
                <b className={`max-w-1/2 flex-none text-right font-extrabold wrap-anywhere ${line.isDone ? 'text-braun-leise line-through' : ''}`}>
                  {formatAmounts(line.amounts)}
                </b>
              )}
            </label>
            {line.itemId && (
              <button
                type="button"
                aria-label={`${line.name} löschen`}
                onClick={() => removeItem(line.itemId!)}
                className="-mr-2.5 grid size-11 flex-none cursor-pointer place-items-center text-braun-leise"
              >
                <CrossIcon size={16} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ClearList({ others }: { others: string[] }) {
  const [isAsking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const toast = useToast();
  if (!isAsking) {
    return (
      <button
        type="button"
        disabled={busy}
        // Somebody may have joined since, and then it is their list too.
        onClick={() => 
          void run(async () => {
            await synchronise();
            setAsking(true);
          })
        }
        className="mx-auto mt-6 flex min-h-11 cursor-pointer items-center px-4 font-bold text-braun-leise underline underline-offset-3"
      >
        Liste leeren
      </button>
    );
  }
  return (
    <div role="alertdialog" aria-label="Rückfrage" className="mt-6 rounded-karte bg-kuerbis-hell p-4 text-espresso">
      <p className="mb-3 font-extrabold">Alles von der Liste nehmen? Rezepte, eigene Einträge und Häkchen sind dann weg{others.length > 0 ? `, auch für ${nameList(others)}` : ''}.</p>
      <div className="flex flex-col gap-2.5">
        <Button look="secondary" autoFocus onClick={() => setAsking(false)}>
          Liste behalten
        </Button>
        <Button
          look="danger"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await clearList();
              toast('Die Liste ist leer.');
            })
          }
        >
          Liste leeren
        </Button>
        <FormError message={error} />
      </div>
    </div>
  );
}
