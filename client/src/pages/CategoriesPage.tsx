import { type FormEvent, useState } from 'react';
import { type Category, LIMITS, textKey } from '../../../shared/recipe.ts';
import { ApiError, request } from '../api.ts';
import { Button } from '../components/Button.tsx';
import { FormError, TextField, inputLook } from '../components/fields.tsx';
import { WORDS } from '../components/GrowingText.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Page } from '../components/Page.tsx';
import { useAction } from '../useAction.ts';
import { useLoad } from '../useLoad.ts';

const recipesOf = (count: number) => (count === 1 ? '1 Rezept' : `${count} Rezepte`);

function describe({ recipes, trashed }: Category): string {
  if (trashed === 0) return recipesOf(recipes);
  return recipes === 0 ? `${recipesOf(trashed)} im Papierkorb` : `${recipesOf(recipes)}, dazu ${trashed} im Papierkorb`;
}

/** What is being done with one of them. Only one at a time. */
type Task = { id: string; kind: 'open' | 'remove' } | { id: string; kind: 'merge'; into: string; isRename?: boolean };

export function CategoriesPage() {
  const { data: categories, setData, error: loadError, load } = useLoad<Category[]>('/admin/categories');
  const action = useAction();
  const [task, setTask] = useState<Task>();
  const [done, setDone] = useState('');

  const show = (next: Task | undefined) => {
    action.setError('');
    setDone('');
    setTask(next);
  };
  const change = (text: string, method: string, path: string, body?: unknown) =>
    action.run(async () => {
      try {
        setData(await request<Category[]>(method, `/admin/categories/${path}`, body));
      } catch (reason) {
        // Someone was faster, on another phone.
        if (reason instanceof ApiError && reason.code === 'category_gone') void load();
        throw reason;
      }
      show(undefined);
      setDone(text);
    });

  function rename(category: Category, name: string) {
    const other = categories?.find(({ id, name: taken }) => id !== category.id && textKey(taken) === textKey(name));
    if (other) return show({ id: category.id, kind: 'merge', into: other.id, isRename: true });
    void change(`„${category.name}“ heißt jetzt „${name.trim()}“.`, 'PATCH', category.id, { name });
  }

  return (
    <Page title="Kategorien" back={{ to: '/verwaltung', label: 'Verwaltung' }}>
      <p className="mb-5 text-braun-leise">Was du hier änderst, gilt für alle Rezepte. Neue Kategorien entstehen beim Schreiben eines Rezepts.</p>
      <p role="status" className="mb-5 rounded-knopf bg-salbei px-4 py-3 wrap-anywhere text-oliv-dunkel empty:hidden">
        {done}
      </p>
      {!task && <div className="mb-5 empty:hidden">{action.error && <FormError message={action.error} />}</div>}
      {!categories ? (
        <LoadState error={loadError} onRetry={load} />
      ) : categories.length === 0 ? (
        <p>Noch hat kein Rezept eine Kategorie.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {categories.map((category) => {
            const own = task?.id === category.id ? task : undefined;
            return (
              <li key={category.id} className="rounded-karte bg-creme shadow-karte">
                <h2>
                  <button
                    type="button"
                    aria-expanded={Boolean(own)}
                    onClick={() => show(own ? undefined : { id: category.id, kind: 'open' })}
                    className="flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-karte px-4.5 py-3 text-left"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-lg leading-tight wrap-anywhere">{category.name}</span>
                      <span className="mt-1 block font-sans text-[15px] text-braun-leise">{describe(category)}</span>
                    </span>
                    <span className="flex-none font-sans font-bold text-oliv">{own ? 'Schließen' : 'Ändern'}</span>
                  </button>
                </h2>
                {own && (
                  <div className="flex flex-col gap-3 border-t border-linie px-4.5 pt-4 pb-4.5">
                    <FormError message={action.error} />
                    {own.kind === 'open' && (
                      <Edit
                        category={category}
                        others={categories.filter(({ id }) => id !== category.id)}
                        busy={action.busy}
                        onRename={(name) => rename(category, name)}
                        onMerge={(into) => show({ id: category.id, kind: 'merge', into })}
                        onRemove={() => show({ id: category.id, kind: 'remove' })}
                      />
                    )}
                    {own.kind === 'merge' && (
                      <Merge
                        from={category}
                        into={categories.find(({ id }) => id === own.into)}
                        isRename={own.isRename}
                        busy={action.busy}
                        onCancel={() => show({ id: category.id, kind: 'open' })}
                        onConfirm={(into) =>
                          void change(`„${category.name}“ gehört jetzt zu „${into.name}“.`, 'POST', `${category.id}/merge`, { into: into.id })
                        }
                      />
                    )}
                    {own.kind === 'remove' && (
                      <Confirm
                        text={`„${category.name}“ entfernen? Betroffen: ${describe(category)}. Die Rezepte bleiben, nur die Kategorie verschwindet.`}
                        yes="Kategorie entfernen"
                        busy={action.busy}
                        onCancel={() => show({ id: category.id, kind: 'open' })}
                        onConfirm={() => void change(`„${category.name}“ ist entfernt.`, 'DELETE', category.id)}
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}

interface EditProps {
  category: Category;
  others: Category[];
  busy: boolean;
  onRename(name: string): void;
  onMerge(into: string): void;
  onRemove(): void;
}

function Edit({ category, others, busy, onRename, onMerge, onRemove }: EditProps) {
  const [name, setName] = useState(category.name);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onRename(name);
  };
  return (
    <>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <TextField label="Kategorie" {...WORDS} value={name} maxLength={LIMITS.tagName} onChange={(event) => setName(event.target.value)} />
        <Button type="submit" disabled={busy || !name.trim() || name.trim() === category.name}>
          Umbenennen
        </Button>
      </form>
      {others.length > 0 && (
        <label className="mt-1 block">
          <span className="mb-1.5 block text-[15px] font-bold">Zusammenlegen mit</span>
          <select value="" disabled={busy} onChange={(event) => onMerge(event.target.value)} className={inputLook}>
            <option value="" disabled>
              Kategorie aussuchen
            </option>
            {others.map((other) => (
              <option key={other.id} value={other.id}>
                {other.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Button look="danger" disabled={busy} onClick={onRemove}>
        Entfernen
      </Button>
    </>
  );
}

interface MergeProps {
  from: Category;
  into: Category | undefined;
  isRename: boolean | undefined;
  busy: boolean;
  onCancel(): void;
  onConfirm(into: Category): void;
}

function Merge({ from, into, isRename, busy, onCancel, onConfirm }: MergeProps) {
  // Meanwhile gone on another phone.
  if (!into) return <p>Die andere Kategorie gibt es nicht mehr.</p>;
  return (
    <Confirm
      text={`${isRename ? `„${into.name}“ gibt es schon. ` : ''}„${from.name}“ mit „${into.name}“ zusammenlegen? Betroffen: ${describe(from)}. Danach gibt es nur noch „${into.name}“.`}
      yes="Zusammenlegen"
      busy={busy}
      onCancel={onCancel}
      onConfirm={() => onConfirm(into)}
    />
  );
}

function Confirm({ text, yes, busy, onCancel, onConfirm }: { text: string; yes: string; busy: boolean; onCancel(): void; onConfirm(): void }) {
  return (
    <div role="alertdialog" aria-label="Rückfrage" className="flex flex-col gap-3">
      <p className="font-bold wrap-anywhere">{text}</p>
      <Button disabled={busy} onClick={onConfirm}>
        {yes}
      </Button>
      <Button look="secondary" autoFocus disabled={busy} onClick={onCancel}>
        Abbrechen
      </Button>
    </div>
  );
}
