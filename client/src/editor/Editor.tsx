import { type ReactNode, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate } from 'react-router';
import type { Question } from '../../../shared/draft.ts';
import { type InputError, LIMITS, type Recipe, type RecipeContent, sameContent } from '../../../shared/recipe.ts';
import { ApiError, request } from '../api.ts';
import { Button } from '../components/Button.tsx';
import { BackIcon } from '../components/icons.tsx';
import { FormError, TextArea, TextField } from '../components/fields.tsx';
import { PortionStepper, portionsText } from '../components/PortionStepper.tsx';
import { useToast } from '../components/Toast.tsx';
import { useKeyboardOpen } from '../keyboard.ts';
import { useSession } from '../session.tsx';
import { useAction } from '../useAction.ts';
import type { Draft, DraftStore } from './draft.ts';
import {
  type Form,
  type IngredientRow,
  type Photo,
  type StepRow,
  newIngredient,
  newKey,
  newStep,
  photosOf,
  readForm,
  sameForm,
  toForm,
} from './form.ts';
import { IngredientRows } from './IngredientRows.tsx';
import { CoverField } from './PhotoField.tsx';
import { Questions } from './Questions.tsx';
import { StepRows } from './StepRows.tsx';
import { Tidy } from './Tidy.tsx';
import { TagPicker } from './TagPicker.tsx';
import { usePhotoUploads } from './usePhotoUploads.ts';

interface EditorProps {
  title: string;
  hint: string;
  /** What the fields start with, and what "unchanged" means. */
  start: Pick<Draft, 'id' | 'baseVersion' | 'form'> & Partial<Pick<Draft, 'questions'>>;
  store: DraftStore;
  /** Where cancelling leads to. */
  exit: string;
  savedText: string;
  discardText: string;
  canDelete?: boolean;
  /** Only for a recipe that was told or photographed: removes the draft on the server. */
  onDiscardDraft?: (() => Promise<void>) | undefined;
  /** It was read from photos. Then saving asks whether they stay with the recipe. */
  isPhotographed?: boolean;
  /** Field whose photo the person came for, "cover" or "step-1". */
  photoPlace?: string | undefined;
}

type Decision =
  | { kind: 'discard' | 'delete' | 'gone' | 'retell' | 'original' }
  /** Someone else saved in the meantime. */
  | { kind: 'conflict'; current: Recipe };

type Removed =
  | { list: 'ingredients'; label: string; index: number; row: IngredientRow }
  | { list: 'steps'; label: string; index: number; row: StepRow }
  | { list: 'photos'; label: string; place: string; photo: Photo }
  /** Everything, from before a proposal was accepted. */
  | { list: 'tidied'; form: Form };

/** Where the cover belongs. The photo of a step belongs to the key of that step. */
export const COVER = 'cover';

/**
 * The one editor for every way to a recipe. It knows nothing about where the content
 * comes from: that is up to "start" and "store".
 */
export function Editor({ title, hint, start, store, exit, savedText, discardText, canDelete = false, onDiscardDraft, isPhotographed = false, photoPlace }: EditorProps) {
  const [restored] = useState(() => store.load());
  // Outside of React's state, because saving must see the very last keystroke.
  const draft = useRef<Draft>(restored ?? { questions: [], ...start, sent: [], tidyId: null });
  const [form, setForm] = useState(draft.current.form);
  const [questions, setQuestions] = useState(draft.current.questions);
  const [tidyId, setTidyId] = useState(draft.current.tidyId);
  /** The proposal is there and waits to be looked at. */
  const [isTidied, setTidied] = useState(false);
  const { canTidy } = useSession();
  const [notice, setNotice] = useState(restored ? 'Deine Eingaben vom letzten Mal sind noch da.' : '');
  const [stored, setStored] = useState(true);
  const [photosStored, setPhotosStored] = useState(true);
  /** "Speichern" was tapped while photos were still on their way. */
  const [waiting, setWaiting] = useState(false);
  const [question, setQuestion] = useState<Decision>();
  /** What someone said about the photos of the page, for this attempt to save. */
  const keepOriginal = useRef<boolean>(undefined);
  const [wrongField, setWrongField] = useState('');
  const [removed, setRemoved] = useState<Removed>();
  const { busy, error, setError, run } = useAction();
  const isKeyboardOpen = useKeyboardOpen();
  const content = useRef<HTMLElement>(null);
  const navigate = useNavigate();
  const toast = useToast();

  // The browser only opens the choice of photos after a tap, so this leads right up to it.
  useEffect(() => {
    const box = photoPlace && content.current?.querySelector(`[data-field="${photoPlace}"]`);
    if (!box) return;
    box.scrollIntoView({ block: 'center' });
    box.querySelector<HTMLElement>('[data-pick-photo]')?.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
  }, []);

  const isDirty = () => !sameForm(draft.current.form, start.form);

  function keep(part: Partial<Draft>) {
    draft.current = { ...draft.current, ...part };
    setStored(store.save(draft.current));
  }

  function change(part: Partial<Form>) {
    const next = { ...draft.current.form, ...part };
    setForm(next);
    setWrongField('');
    setError('');
    keep({ form: next });
    // Typed and taken back again. Nothing is left that would be worth keeping.
    if (!isDirty() && draft.current.sent.length === 0 && !draft.current.tidyId) store.clear();
    // Getting everything back would now take away what was typed since.
    setRemoved((current) => (current?.list === 'tidied' ? undefined : current));
  }

  function answer(question: Question) {
    const left = draft.current.questions.filter((other) => other !== question);
    setQuestions(left);
    keep({ questions: left });
  }

  function showField(question: Question) {
    if (question.kind === 'title') focusField('title');
    if (question.kind === 'portions') {
      const box = content.current?.querySelector('[data-field="portions"]');
      box?.scrollIntoView({ block: 'center' });
      box?.querySelector('button')?.focus({ preventScroll: true });
    }
    if (question.kind === 'amounts') {
      const index = draft.current.form.ingredients.findIndex(({ name, amount }) => !amount && question.names.includes(name));
      if (index >= 0) focusField(`ingredient-${index}`);
    }
  }

  /** Puts back the word that was heard, wherever the other one was used. */
  function restoreHeard({ heard, understood }: { heard: string; understood: string }) {
    const pattern = new RegExp(`(?<!\\p{L})${understood.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{L})`, 'giu');
    const back = (text: string) => text.replace(pattern, () => heard);
    const { title, description, ingredients, steps } = draft.current.form;
    change({
      title: back(title).slice(0, LIMITS.title),
      description: back(description).slice(0, LIMITS.description),
      ingredients: ingredients.map((row) => ({ ...row, name: back(row.name).slice(0, LIMITS.ingredientName) })),
      steps: steps.map((row) => ({ ...row, text: back(row.text).slice(0, LIMITS.stepText) })),
    });
  }

  function readCurrent(): RecipeContent | null {
    try {
      return readForm(form, { needsTitle: false });
    } catch {
      return null;
    }
  }

  function forgetTidy() {
    const { tidyId: id } = draft.current;
    setTidyId(null);
    setTidied(false);
    if (!id) return;
    keep({ tidyId: null });
    if (!isDirty() && draft.current.sent.length === 0) store.clear();
    // Nobody waits for this. What stays behind disappears by itself after a week.
    request('DELETE', `/tidy/${id}`).catch(() => {});
  }

  function tidyUp() {
    forgetTidy();
    setError('');
    setWrongField('');
    let recipe: RecipeContent;
    try {
      recipe = readForm(draft.current.form, { needsTitle: false });
    } catch (reason) {
      const { field, message } = reason as InputError;
      setError(message);
      setWrongField(field);
      focusField(field);
      return;
    }
    if (photosOf(draft.current.form).some(({ imageId }) => !imageId)) {
      return setError('Ein Foto ist noch nicht hochgeladen. Warte einen Moment, dann geht das Aufräumen.');
    }
    const id = newKey();
    const send = () => request('PUT', `/tidy/${id}`, { recipe });
    void run(async () => {
      // Noted before sending: the app may be closed before the answer arrives.
      keep({ tidyId: id });
      try {
        // It may have arrived although the answer got lost. The same id makes sure that it is paid once.
        await send().catch((reason) => (reason instanceof ApiError ? Promise.reject(reason) : send()));
        setTidyId(id);
      } catch (reason) {
        forgetTidy();
        throw reason;
      }
    });
  }

  function acceptTidied(recipe: RecipeContent) {
    const before = draft.current.form;
    forgetTidy();
    change(toForm(recipe));
    setRemoved({ list: 'tidied', form: before });
  }

  const uploads = usePhotoUploads(photosOf(form), (key, imageId) => {
    const place = (photo: Photo | null) => (photo?.key === key ? { key, imageId } : photo);
    const { cover, steps } = draft.current.form;
    // Not "change": that would remove a message which has nothing to do with it.
    const next = { ...draft.current.form, cover: place(cover), steps: steps.map((row) => ({ ...row, photo: place(row.photo) })) };
    setForm(next);
    keep({ form: next });
  });

  function setPhoto(place: string, photo: Photo | null) {
    if (place === COVER) change({ cover: photo });
    else change({ steps: draft.current.form.steps.map((row) => (row.key === place ? { ...row, photo } : row)) });
  }

  async function pickPhoto(place: string, file: File) {
    const { photo, kept } = uploads.add(file);
    setRemoved(undefined);
    // Without waiting for the phone, otherwise a quick "Speichern" would miss the photo.
    setPhoto(place, photo);
    if (!(await kept)) setPhotosStored(false);
  }

  function removePhoto(place: string) {
    const { cover, steps } = draft.current.form;
    const index = steps.findIndex(({ key }) => key === place);
    const photo = place === COVER ? cover : steps[index]?.photo;
    if (!photo) return;
    setPhoto(place, null);
    setRemoved({ list: 'photos', label: place === COVER ? 'Titelbild' : `Foto zu Schritt ${index + 1}`, place, photo });
  }

  // Goes on by itself once the last photo has arrived.
  useEffect(() => {
    if (!waiting || question) return;
    const missing = photosOf(form).filter(({ imageId }) => !imageId);
    if (missing.length === 0) save();
    else if (missing.some(({ key }) => uploads.states.get(key)?.error)) stopForPhoto();
  }, [waiting, question, form, uploads.states]);

  function stopForPhoto() {
    setWaiting(false);
    setError('Ein Foto ist noch nicht hochgeladen. Versuch es dort noch einmal oder entferne es.');
    const { cover, steps } = draft.current.form;
    const failed = (photo: Photo | null) => Boolean(photo && uploads.states.get(photo.key)?.error);
    const field = failed(cover) ? COVER : `step-${steps.findIndex(({ photo }) => failed(photo))}`;
    content.current?.querySelector(`[data-field="${field}"]`)?.scrollIntoView({ block: 'center' });
  }

  function leave(to: string, message?: string) {
    uploads.forget();
    forgetTidy();
    store.clear();
    void navigate(to, { replace: true });
    if (message) toast(message);
  }

  function focusField(field: string) {
    const box = content.current?.querySelector(`[data-field="${field}"]`);
    const target = box?.matches('input, textarea') ? box : box?.querySelector('input, textarea');
    (target as HTMLElement | null | undefined)?.focus();
    box?.scrollIntoView({ block: 'center' });
  }

  function save() {
    setQuestion(undefined);
    setWrongField('');
    setWaiting(false);
    let recipe: RecipeContent;
    try {
      recipe = readForm(draft.current.form);
    } catch (reason) {
      const { field, message } = reason as InputError;
      setError(message);
      setWrongField(field);
      focusField(field);
      return;
    }
    const missing = photosOf(draft.current.form).filter(({ imageId }) => !imageId);
    if (missing.some(({ key }) => uploads.states.get(key)?.error)) return stopForPhoto();
    if (missing.length > 0) {
      setError('');
      setWaiting(true);
      return;
    }
    if (isPhotographed && keepOriginal.current === undefined) return setQuestion({ kind: 'original' });
    void run(async () => {
      try {
        const earlier = draft.current.sent;
        // Noted before sending: the app may be closed before the answer arrives.
        keep({ sent: [...earlier, recipe].slice(-5) });
        const put = () =>
          request<Recipe>('PUT', `/recipes/${draft.current.id}`, {
            baseVersion: draft.current.baseVersion,
            recipe,
            ...(isPhotographed ? { keepOriginal: keepOriginal.current } : {}),
          });
        let saved: Recipe;
        try {
          saved = await put();
        } catch (reason) {
          if (!(reason instanceof ApiError) || reason.code !== 'recipe_conflict') throw reason;
          const current = reason.current as Recipe;
          if (!earlier.some((attempt) => sameContent(attempt, current))) {
            setQuestion({ kind: 'conflict', current });
            return;
          }
          // The "other" change is the own one from an attempt whose answer got lost.
          keep({ baseVersion: current.updatedAt });
          saved = await put();
        }
        leave(`/rezepte/${saved.id}`, savedText);
      } catch (reason) {
        if (reason instanceof ApiError && reason.code === 'recipe_gone') setQuestion({ kind: 'gone' });
        else throw reason;
      }
    });
  }

  function remove() {
    setQuestion(undefined);
    void run(async () => {
      try {
        await request('DELETE', `/recipes/${draft.current.id}`);
      } catch (reason) {
        // Already deleted, by someone else or by an attempt whose answer got lost.
        if (!(reason instanceof ApiError) || reason.code !== 'recipe_gone') throw reason;
      }
      leave('/', 'Rezept gelöscht. Ein Admin kann es 30 Tage lang zurückholen.');
    });
  }

  function discardDraft(to: string, message?: string) {
    setQuestion(undefined);
    void run(async () => {
      await onDiscardDraft!();
      leave(to, message);
    });
  }

  function add(list: 'ingredients' | 'steps') {
    const count = draft.current.form[list].length;
    flushSync(() => {
      setRemoved(undefined);
      if (list === 'steps') change({ steps: [...draft.current.form.steps, newStep()] });
      else change({ ingredients: [...draft.current.form.ingredients, newIngredient()] });
    });
    // Within the tap, otherwise the iPhone does not open its keyboard.
    focusField(`${list === 'steps' ? 'step' : 'ingredient'}-${count}`);
  }

  function undoRemoval() {
    if (!removed) return;
    if (removed.list === 'tidied') change(removed.form);
    else if (removed.list === 'photos') setPhoto(removed.place, removed.photo);
    else if (removed.list === 'steps') change({ steps: draft.current.form.steps.toSpliced(removed.index, 0, removed.row) });
    else change({ ingredients: draft.current.form.ingredients.toSpliced(removed.index, 0, removed.row) });
    setRemoved(undefined);
  }

  return (
    <>
      <title>{`${title} · Mundwerk`}</title>
      {/* What is typed while saving would be lost, so nothing can be typed. */}
      <main ref={content} inert={busy} className="relative min-h-0 flex-1 scroll-py-4 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-seite pt-[max(26px,env(safe-area-inset-top))] pb-7">
          {onDiscardDraft && (
            // What was changed stays on the phone, the draft waits on the start page.
            <Link to={exit} className="-mt-3 mb-1 -ml-1.5 inline-flex min-h-11 items-center gap-1 pr-3 font-bold text-oliv">
              <BackIcon size={22} />
              Später prüfen
            </Link>
          )}
          <h1 className="text-[31px] leading-[1.1]">{title}</h1>
          <p className="mt-2 mb-4.5 text-braun-leise">{hint}</p>
          {notice && (
            <p role="status" className="mb-4.5 rounded-knopf bg-salbei px-4 py-3 text-oliv-dunkel">
              {notice}
            </p>
          )}
          {!(stored && photosStored) && (
            <p role="alert" className="mb-4.5 rounded-knopf bg-kuerbis-hell px-4 py-3 font-bold text-espresso">
              Dein Handy merkt sich gerade {stored ? 'keine Fotos' : 'nichts'}. Speichere, bevor du die App schließt.
            </p>
          )}

          <div className="flex flex-col gap-4">
            <div data-field={COVER}>
              <CoverField
                label="Titelbild"
                photo={form.cover}
                uploads={uploads}
                onPick={(file) => void pickPhoto(COVER, file)}
                onRemove={() => removePhoto(COVER)}
              />
            </div>
            <TextArea
              label="Name"
              singleLine
              data-field="title"
              aria-invalid={wrongField === 'title'}
              autoComplete="off"
              enterKeyHint="done"
              maxLength={LIMITS.title}
              placeholder="Wie heißt das Gericht?"
              className="font-serif text-xl aria-invalid:border-rot"
              value={form.title}
              onChange={(title) => change({ title })}
            />
            <TextArea
              label="Beschreibung"
              hint={`Wenn du magst, höchstens ${LIMITS.description} Zeichen.`}
              data-field="description"
              aria-invalid={wrongField === 'description'}
              maxLength={LIMITS.description}
              placeholder="z. B. Das gab es sonntags bei Oma."
              className="aria-invalid:border-rot"
              value={form.description}
              onChange={(description) => change({ description })}
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="Dauer in Minuten"
                data-field="minutes"
                aria-invalid={wrongField === 'minutes'}
                inputMode="numeric"
                autoComplete="off"
                maxLength={5}
                placeholder="z. B. 30"
                className="placeholder:text-braun-leise aria-invalid:border-rot"
                value={form.minutes}
                onChange={(event) => change({ minutes: event.target.value })}
              />
              <div role="group" aria-labelledby="portionen" data-field="portions">
                <p id="portionen" className="mb-1.5 text-[15px] font-bold">
                  Portionen
                </p>
                <PortionStepper className="h-13 justify-between" value={form.portions} onChange={(portions) => change({ portions })}>
                  <span className="text-xl">{form.portions}</span>
                </PortionStepper>
              </div>
            </div>
            <TagPicker selected={form.tags} onChange={(tags) => change({ tags })} />
            <Questions
              questions={questions}
              isWritten={isPhotographed}
              title={form.title}
              portions={form.portions}
              onDone={answer}
              onShow={showField}
              onHeard={(question) => {
                answer(question);
                restoreHeard(question);
              }}
            />
          </div>

          <h2 className="mt-7 mb-2.5 text-[22px]">Zutaten für {portionsText(form.portions)}</h2>
          <IngredientRows
            rows={form.ingredients}
            onChange={(ingredients) => change({ ingredients })}
            onRemove={(index) => {
              const row = form.ingredients[index]!;
              change({ ingredients: form.ingredients.toSpliced(index, 1) });
              setRemoved(row.amount || row.name ? { list: 'ingredients', label: `Zutat ${index + 1}`, index, row } : undefined);
            }}
          />
          {form.ingredients.length < LIMITS.ingredients && <AddButton onClick={() => add('ingredients')}>+ Zutat</AddButton>}

          <h2 className="mt-7 mb-1 text-[22px]">Schritte</h2>
          <p className="mb-3.5 text-[15px] text-braun-leise">
            {form.steps.some(({ quote }) => quote) && `Oben, was ${isPhotographed ? 'auf dem Foto steht' : 'du gesagt hast'}. Darunter, was daraus wurde. `}
            Am Punktegriff ziehen oder mit den Pfeilen verschieben.
          </p>
          <StepRows
            rows={form.steps}
            ingredients={form.ingredients}
            uploads={uploads}
            isWritten={isPhotographed}
            onPickPhoto={(key, file) => void pickPhoto(key, file)}
            onRemovePhoto={removePhoto}
            onChange={(steps) => change({ steps })}
            onRemove={(index) => {
              const row = form.steps[index]!;
              change({ steps: form.steps.toSpliced(index, 1) });
              setRemoved(row.text || row.photo ? { list: 'steps', label: `Schritt ${index + 1}`, index, row } : undefined);
            }}
          />
          {form.steps.length < LIMITS.steps && <AddButton onClick={() => add('steps')}>+ Schritt</AddButton>}

          {tidyId ? (
            <div data-field="tidy" className="mt-7">
              <Tidy
                key={tidyId}
                id={tidyId}
                current={readCurrent()}
                onReady={() => setTidied(true)}
                onAccept={acceptTidied}
                onDrop={forgetTidy}
                onAgain={tidyUp}
              />
            </div>
          ) : (
            canTidy &&
            (form.ingredients.some(({ name }) => name.trim()) || form.steps.some(({ text }) => text.trim())) && (
              <div className="mt-7">
                <Button look="secondary" disabled={busy} onClick={tidyUp}>
                  Aufräumen
                </Button>
                <p className="mt-1.5 text-[15px] text-braun-leise">
                  Claude verbessert Schreibfehler und ordnet Zutaten und Schritte. Du siehst den Vorschlag, bevor sich etwas ändert.
                </p>
              </div>
            )
          )}

          {canDelete && (
            <button
              type="button"
              onClick={() => setQuestion({ kind: 'delete' })}
              className="mt-4.5 min-h-12.5 w-full cursor-pointer font-bold text-rot underline"
            >
              Rezept löschen
            </button>
          )}
          {onDiscardDraft && (
            <button
              type="button"
              onClick={() => setQuestion({ kind: 'discard' })}
              className="mt-4.5 min-h-12.5 w-full cursor-pointer font-bold text-rot underline"
            >
              Entwurf verwerfen
            </button>
          )}
        </div>
      </main>

      {question ? (
        <QuestionBar text={questionText(question, discardText, isPhotographed)} onStay={() => setQuestion(undefined)}>
          {question.kind === 'discard' && (
            <AnswerButton onClick={() => (onDiscardDraft ? discardDraft(exit, 'Entwurf verworfen.') : leave(exit))}>Verwerfen</AnswerButton>
          )}
          {question.kind === 'retell' && (
            <AnswerButton onClick={() => discardDraft(isPhotographed ? '/neu/fotos' : '/neu')}>{isPhotographed ? 'Neu fotografieren' : 'Neu erzählen'}</AnswerButton>
          )}
          {question.kind === 'original' &&
            ([true, false] as const).map((isKept) => (
              <AnswerButton
                key={String(isKept)}
                onClick={() => {
                  keepOriginal.current = isKept;
                  save();
                }}
              >
                {isKept ? 'Original aufheben' : 'Ohne Original speichern'}
              </AnswerButton>
            ))}
          {question.kind === 'delete' && <AnswerButton onClick={remove}>Löschen</AnswerButton>}
          {question.kind === 'gone' && (
            <AnswerButton
              onClick={() => {
                keep({ id: newKey(), baseVersion: null, sent: [] });
                save();
              }}
            >
              Als neues Rezept speichern
            </AnswerButton>
          )}
          {question.kind === 'conflict' && (
            <>
              <Link
                to={`/rezepte/${question.current.id}`}
                className="flex min-h-12.5 items-center justify-center rounded-knopf border-2 border-espresso px-4 text-center font-extrabold"
              >
                Andere Fassung ansehen
              </Link>
              <AnswerButton
                onClick={() => {
                  keep({ baseVersion: question.current.updatedAt });
                  save();
                }}
              >
                Durch meine Fassung ersetzen
              </AnswerButton>
            </>
          )}
        </QuestionBar>
      ) : (
        <div className="flex-none bg-creme shadow-[0_-2px_0_var(--color-linie)] empty:hidden">
          {/* The keyboard leaves little space. The buttons can wait, messages cannot. */}
          {(!isKeyboardOpen || error || removed || waiting) && (
            <div
              className={`mx-auto max-w-2xl px-seite ${isKeyboardOpen ? 'py-1.5' : 'pt-3 pb-[max(12px,env(safe-area-inset-bottom))] [@container(max-height:360px)]:py-1.5'}`}
            >
              <div className={`empty:hidden ${isKeyboardOpen ? '' : 'mb-2'}`}>{error && <FormError message={error} />}</div>
              {isTidied && !isKeyboardOpen && (
                <div className="mb-1 flex items-center justify-between gap-3">
                  <span role="status">Fertig aufgeräumt.</span>
                  <button
                    type="button"
                    onClick={() => {
                      setTidied(false);
                      content.current?.querySelector('[data-field="tidy"]')?.scrollIntoView({ block: 'start' });
                    }}
                    className="min-h-11 cursor-pointer px-2 font-extrabold text-oliv underline"
                  >
                    Ansehen
                  </button>
                </div>
              )}
              {removed && (
                <div className="mb-1 flex items-center justify-between gap-3">
                  <span role="status">{removed.list === 'tidied' ? 'Vorschlag übernommen.' : `${removed.label} entfernt.`}</span>
                  <button type="button" onClick={undoRemoval} className="min-h-11 cursor-pointer px-2 font-extrabold text-oliv underline">
                    Zurückholen
                  </button>
                </div>
              )}
              {isKeyboardOpen ? (
                waiting && <p role="status">Wartet auf Fotos …</p>
              ) : (
                <div className="flex gap-2.5">
                  <Button
                    look="secondary"
                    className="w-auto! flex-none font-extrabold!"
                    disabled={busy}
                    onClick={() => {
                      setWaiting(false);
                      if (onDiscardDraft) setQuestion({ kind: 'retell' });
                      else if (isDirty()) setQuestion({ kind: 'discard' });
                      else leave(exit);
                    }}
                  >
                    {!onDiscardDraft ? 'Abbrechen' : isPhotographed ? 'Neue Fotos' : 'Neu erzählen'}
                  </Button>
                  <Button className="min-w-0 flex-1 text-[17px]" disabled={busy || waiting}
                    onClick={() => {
                      keepOriginal.current = undefined;
                      save();
                    }}
                  >
                    {waiting ? 'Wartet auf Fotos …' : busy ? 'Einen Moment …' : 'Speichern'}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function questionText(question: Decision, discardText: string, isPhotographed: boolean): string {
  switch (question.kind) {
    case 'discard':
      return discardText;
    case 'retell':
      return isPhotographed
        ? 'Neu fotografieren? Dieser Entwurf wird dann mit den Fotos verworfen.'
        : 'Neu erzählen? Dieser Entwurf wird dann mit der Aufnahme verworfen.';
    case 'original':
      return 'Original am Rezept aufheben? Dann können alle in der Familie die Fotos der Seite ansehen. Sonst werden sie jetzt gelöscht.';
    case 'delete':
      return 'Rezept für alle löschen?';
    case 'gone':
      return 'Dieses Rezept wurde inzwischen gelöscht. Deine Eingaben sind noch da.';
    case 'conflict':
      return 'Jemand hat dieses Rezept inzwischen geändert. Es wurde nichts überschrieben, und deine Eingaben sind noch da.';
  }
}

function AddButton({ onClick, children }: { onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-3 min-h-12.5 w-full cursor-pointer rounded-knopf border-2 border-dashed border-oliv font-extrabold text-oliv"
    >
      {children}
    </button>
  );
}

function AnswerButton({ onClick, children }: { onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-12.5 cursor-pointer rounded-knopf border-2 border-espresso px-4 font-extrabold"
    >
      {children}
    </button>
  );
}

function QuestionBar({ text, onStay, children }: { text: string; onStay(): void; children: ReactNode }) {
  return (
    <div role="alertdialog" aria-label="Rückfrage" className="max-h-full flex-none overflow-y-auto bg-kuerbis-hell text-espresso">
      <div className="mx-auto max-w-2xl px-seite pt-4 pb-[max(18px,env(safe-area-inset-bottom))]">
        <p className="mb-3 font-extrabold">{text}</p>
        <div className="flex flex-wrap gap-2.5 *:flex-auto">
          <button
            type="button"
            autoFocus
            onClick={onStay}
            className="min-h-12.5 cursor-pointer rounded-knopf bg-oliv px-4 font-extrabold text-creme"
          >
            Weiter bearbeiten
          </button>
          {children}
        </div>
      </div>
    </div>
  );
}
