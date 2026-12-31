// What server and client know about a recording on its way to a recipe.
import { LIMITS, type RecipeContent } from './recipe.ts';

export const MAX_RECORDING_SECONDS = 10 * 60;
/** Ten minutes have about 4 MB. nginx lets 20 MB through. */
export const MAX_RECORDING_SIZE = 19 * 1024 * 1024;
export const DRAFT_DAYS = 30;

export type DraftStatus = 'uploaded' | 'transcribing' | 'structuring' | 'ready' | 'failed';
export type SpeechService = 'whisper' | 'elevenlabs';

/** What the editor opens with. */
export interface DraftResult {
  recipe: RecipeContent;
}

export interface DraftSummary {
  id: string;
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
export function textToRecipe(transcript: string): RecipeContent {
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
    steps: steps.map((text) => ({ text, imageId: null })),
  };
}
