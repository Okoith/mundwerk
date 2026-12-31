import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { formatAmount, scale } from '../../shared/amounts.ts';
import { LIMITS, type Recipe } from '../../shared/recipe.ts';
import { HttpError } from './errors.ts';
import { oneAtATime } from './heavy.ts';
import { imagesPath, uploadsPath } from './paths.ts';
import type { PdfRecipe } from './pdf-layout.ts';

const RENDERER = path.join(import.meta.dirname, 'render-pdf.ts');
const run = promisify(execFile);

/** What render-pdf.ts gets: all texts are ready, the photos are paths. */
export type PdfJob = Omit<PdfRecipe, 'picture' | 'steps'> & { cover: string | null; steps: { text: string; photo: string | null }[] };

const count = (number: number, one: string, many: string) => `${number} ${number === 1 ? one : many}`;

export function describeRecipe(recipe: Recipe, portions: number, dataDir: string): PdfJob {
  const file = (id: string | null) => id && path.join(imagesPath(dataDir), `${id}.webp`);
  const { title, author, description, minutes, basePortions, ingredients, steps } = recipe;
  return {
    title,
    author: author.name,
    description,
    facts: [count(portions, 'Portion', 'Portionen'), ...(minutes === null ? [] : [count(minutes, 'Minute', 'Minuten')])],
    cover: file(recipe.coverImageId ?? recipe.illustrationId),
    ingredients: ingredients.map((ingredient) => ({ amount: formatAmount(scale(ingredient, basePortions, portions)), name: ingredient.name })),
    steps: steps.map(({ text, imageId }) => ({ text, photo: file(imageId) })),
  };
}

/** From the address, so it is text. Without it the recipe stays as it is. */
export function readPortions(value: unknown, basePortions: number): number {
  if (value === undefined) return basePortions;
  const portions = typeof value === 'string' && /^\d{1,3}$/.test(value) ? Number(value) : 0;
  if (portions < 1 || portions > LIMITS.portions) throw new HttpError(400, `Wähl zwischen 1 und ${LIMITS.portions} Portionen.`);
  return portions;
}

/**
 * One after the other and in a process of its own, for the same reason as the photos.
 * Nothing of it stays. Returns nothing if nobody waits for it any more.
 */
export async function createPdf(job: PdfJob, dataDir: string, isGone: () => boolean): Promise<Buffer | undefined> {
  return oneAtATime(async () => {
    if (isGone()) return undefined;
    fs.mkdirSync(uploadsPath(dataDir), { recursive: true });
    const base = path.join(uploadsPath(dataDir), randomUUID());
    const [source, target] = [`${base}.json`, `${base}.pdf`];
    try {
      fs.writeFileSync(source, JSON.stringify(job));
      const { stderr } = await run(process.execPath, [RENDERER, source, target], { timeout: 60_000, killSignal: 'SIGKILL' });
      if (stderr) console.error(stderr.trim());
      return fs.readFileSync(target);
    } finally {
      for (const file of [source, target]) fs.rmSync(file, { force: true });
    }
  });
}
