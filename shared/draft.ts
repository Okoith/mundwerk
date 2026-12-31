// What server and client know about a recording or photos on their way to a recipe.
import { LIMITS, type RecipeContent } from './recipe.ts';

export const MAX_RECORDING_SECONDS = 10 * 60;
/** Ten minutes have about 4 MB. nginx lets 20 MB through. */
export const MAX_RECORDING_SIZE = 19 * 1024 * 1024;
export const DRAFT_DAYS = 30;
/** Pages of one recipe. */
export const MAX_PAGES = 5;

/** Photos arrive one by one first, and may show more than one recipe. */
export type DraftStatus = 'receiving' | 'uploaded' | 'transcribing' | 'structuring' | 'asking' | 'ready' | 'failed';
export type DraftKind = 'recording' | 'photos';
export type SpeechService = 'whisper' | 'elevenlabs';

/** Something Claude could not know or only assumes. Every one of them can be skipped. */
export type Question =
  /** All missing amounts in one question instead of ten. */
  | { kind: 'amounts'; names: string[] }
  /** Nobody said for how many. The recipe has the suggestion. */
  | { kind: 'portions' }
  /** Nobody said a name. The recipe has the suggestion. */
  | { kind: 'title' }
  | { kind: 'misheard'; heard: string; understood: string }
  | { kind: 'open'; text: string };

/** What the editor opens with. */
export interface DraftResult {
  recipe: RecipeContent;
  /** For each step what was said or what is written there, word for word. */
  quotes: (string | null)[];
  questions: Question[];
}

/** "Aufräumen" in the editor. */
export interface TidyJob {
  id: string;
  status: 'waiting' | 'ready' | 'failed';
  /** What it was asked for. If the editor says something else by now, the proposal no longer fits. */
  input: RecipeContent;
  result: RecipeContent | null;
  error: string | null;
}

export interface DraftSummary {
  id: string;
  kind: DraftKind;
  status: DraftStatus;
  /** Another job comes first. */
  isWaiting: boolean;
  title: string;
  /** How long the recording is, as measured by the phone. */
  seconds: number | null;
  createdAt: string;
  error: string | null;
}

export interface Draft extends DraftSummary {
  transcript: string | null;
  /** The photos in their order, below /api/drafts/<id>/photos. Empty for a recording. */
  photos: string[];
  /** The recipes on the photos, if someone has to say which one is meant. */
  choices: string[];
  /** How far the listening got. */
  progress: {
    /** From 0 to 1. */
    share: number;
    /** Only once there is a pace to conclude it from. */
    remainingSeconds: number | null;
  } | null;
  result: DraftResult | null;
}

export const countWords = (text: string) => text.match(/[\p{L}\p{M}\d]+(?:[.,'’-][\p{L}\p{M}\d]+)*/gu)?.length ?? 0;

/** For the case that nobody tidies up: what was heard becomes the steps, everything else stays empty. */
export const rawResult = (transcript: string): DraftResult => ({ recipe: textToRecipe(transcript), quotes: [], questions: [] });

function textToRecipe(transcript: string): RecipeContent {
  const steps: string[] = [];
  // Only longer than one step for people who talk for minutes.
  for (let rest = transcript.trim(); rest && steps.length < LIMITS.steps; ) {
    const part = rest.slice(0, LIMITS.stepText);
    const isLast = part.length === rest.length;
    const sentence = Math.max(...['. ', '! ', '? '].map((end) => part.lastIndexOf(end))) + 1;
    const end = isLast ? part.length : sentence || part.lastIndexOf(' ') + 1 || part.length;
    steps.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  return {
    title: '',
    description: '',
    minutes: null,
    basePortions: 4,
    tags: [],
    coverImageId: null,
    ingredients: [],
    steps: steps.map((text) => ({ text, imageId: null, ingredients: [] })),
  };
}
