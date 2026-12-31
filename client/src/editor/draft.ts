import type { Question } from '../../../shared/draft.ts';
import { type RecipeContent, describeOrigin, sameContent } from '../../../shared/recipe.ts';
import { type Form, emptyForm, photosOf, readForm } from './form.ts';

/** Unsaved input. Kept on the phone until it is saved or discarded. */
export interface Draft {
  id: string;
  /** The version the changes are based on, null for a new recipe. */
  baseVersion: string | null;
  form: Form;
  /**
   * What was sent without an answer. If the server has exactly this, the attempt had
   * worked and nobody else changed anything.
   */
  sent: RecipeContent[];
  /** What Claude still wants to know, see Questions.tsx. */
  questions: Question[];
  /** The request to tidy up that is running or waits for an answer. */
  tidyId: string | null;
}

export interface DraftStore {
  load(): Draft | null;
  /** Returns false if the phone does not keep it. */
  save(draft: Draft): boolean;
  clear(): void;
}

/** Whether a draft has been saved already and nothing was typed since. */
export function isFinished({ form, sent }: Draft, recipe: RecipeContent): boolean {
  try {
    const uploaded = photosOf(form).every(({ imageId }) => imageId);
    return sent.length > 0 && uploaded && sameContent(readForm(form), recipe);
  } catch {
    return false;
  }
}

/** One draft per account and recipe, so that nobody sees the input of someone else. */
export function draftStore(userId: string, recipe: string): DraftStore {
  const key = `mundwerk:entwurf:${userId}:${recipe}`;
  return {
    load() {
      try {
        const draft = JSON.parse(localStorage.getItem(key) ?? 'null') as Draft | null;
        if (typeof draft?.id !== 'string' || !draft.form) return null;
        // An older version of the app may not have known all fields.
        const { origin, ...known } = draft.form as Form & { origin?: string };
        const form = { ...emptyForm(), ...known, description: known.description ?? describeOrigin(origin) };
        const steps = form.steps.map((step) => ({ ...step, photo: step.photo ?? null, ingredients: step.ingredients ?? [], quote: step.quote ?? null }));
        return { ...draft, form: { ...form, steps }, sent: draft.sent ?? [], questions: draft.questions ?? [], tidyId: draft.tidyId ?? null };
      } catch {
        return null;
      }
    },
    save(draft) {
      try {
        localStorage.setItem(key, JSON.stringify(draft));
        return true;
      } catch {
        return false;
      }
    },
    clear() {
      try {
        localStorage.removeItem(key);
      } catch {
        // Nothing could be stored either.
      }
    },
  };
}
