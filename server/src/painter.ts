import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { RecipeContent } from '../../shared/recipe.ts';
import type { Answer, Claude } from './claude.ts';
import { StageError } from './errors.ts';
import { PICTURE_PROMPT, describeForPicture } from './picture-prompt.ts';
import { SCENE_SCHEMA, type Scene, SceneError, drawScene, readScene } from './picture-scene.ts';

const RENDERER = path.join(import.meta.dirname, 'render-picture.ts');
const run = promisify(execFile);
/** A scene has a few hundred tokens, the rest is for thinking. */
const MAX_TOKENS = 8000;

interface Wish {
  userId: string | null;
  /** By itself and not because someone asked for it. */
  isAutomatic?: boolean;
  purpose?: 'illustration' | 'trial';
  /** The same one always gets the same of the grounds that Claude finds fitting. */
  key: string;
  /** What was paid for, before anybody has checked it. */
  onAnswer?: (answer: Answer) => void;
  signal?: AbortSignal | undefined;
}

/** Asks Claude which blocks show a dish best. */
export class Painter {
  readonly claude: Claude;

  constructor(claude: Claude) {
    this.claude = claude;
  }

  get problem(): string | undefined {
    return this.claude.problem;
  }

  async compose(recipe: Pick<RecipeContent, 'title' | 'ingredients' | 'steps'>, { userId, key, isAutomatic = false, purpose = 'illustration', onAnswer, signal }: Wish): Promise<{ scene: Scene; answer: Answer }> {
    const answer = await this.claude.ask({
      userId,
      isAutomatic,
      purpose,
      signal,
      system: PICTURE_PROMPT,
      content: describeForPicture(recipe),
      schema: SCENE_SCHEMA,
      maxTokens: MAX_TOKENS,
    });
    onAnswer?.(answer);
    let scene: Scene | null;
    try {
      scene = readScene(answer.data, key);
    } catch (error) {
      if (!(error instanceof SceneError)) throw error;
      console.error(`Picture refused: ${error.message}`);
      answer.reject('picture_unusable');
      throw new StageError('picture_unusable');
    }
    if (!scene) throw new StageError('picture_no_blocks');
    return { scene, answer };
  }
}

/** Writes both sizes. In a process of its own, which gives back all of its memory. */
export async function render(scene: Scene, full: string, small: string): Promise<void> {
  const drawing = `${full}.svg`;
  fs.writeFileSync(drawing, drawScene(scene));
  try {
    await run(process.execPath, [RENDERER, drawing, full, small], { timeout: 60_000, killSignal: 'SIGKILL' });
  } finally {
    fs.rmSync(drawing, { force: true });
  }
}
