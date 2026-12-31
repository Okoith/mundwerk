// Called by recipe-pdf.ts with the recipe as JSON and the file to write.
import { createWriteStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import sharp from 'sharp';
import { type PdfRecipe, drawRecipe } from './pdf-layout.ts';
import type { PdfJob } from './recipe-pdf.ts';

// See convert-photo.ts. Only photos from the app's own folder get here.
sharp.cache(false);
sharp.concurrency(1);
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: ['VipsForeignLoadWebp'] });

const [source, target] = process.argv.slice(2) as [string, string];
const { cover, steps, ...recipe } = JSON.parse(await readFile(source, 'utf8')) as PdfJob;

/** About 300 dots per inch for the cover and 260 for a step, enough for paper and small enough for a mail. */
async function shrink(file: string | null, width: number): Promise<Buffer | null> {
  if (!file) return null;
  try {
    return await sharp(file).resize(width, (width * 3) / 4, { fit: 'cover' }).flatten({ background: '#ffffff' }).jpeg({ quality: 78 }).toBuffer();
  } catch (error) {
    // A recipe without one of its photos is better than none.
    console.error(`Photo missing in the PDF: ${(error as Error).message}`);
    return null;
  }
}

const drawn: PdfRecipe = { ...recipe, picture: await shrink(cover, 920), steps: [] };
for (const { text, photo } of steps) drawn.steps.push({ text, picture: await shrink(photo, 460) });
await drawRecipe(drawn, (document) => pipeline(document as unknown as NodeJS.ReadableStream, createWriteStream(target)));
if (process.env.PDF_MEASURE) console.log(process.resourceUsage().maxRSS);
