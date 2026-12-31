/*
 * Has Claude read photos of one recipe for real. Costs money, so it only runs by hand and
 * never in tests. The folder holds 1 to 5 photos, they are read in the order of their names:
 *
 *   docker compose exec app node server/src/probe-photos.ts /data/probe-fotos
 *
 * If several recipes are on them, the name of one can be given as a second word. Saves no
 * recipe and changes no photo. The costs count for the month in the administration.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { MAX_PAGES } from '../../shared/draft.ts';
import { textKey } from '../../shared/recipe.ts';
import { Claude } from './claude.ts';
import { config, readIngredientNames } from './config.ts';
import { openDatabase } from './db.ts';
import { HttpError, StageError } from './errors.ts';
import { convertPhoto } from './images.ts';
import { imageTokens } from './photo-limits.ts';
import { costLine, printRecipe } from './probe-print.ts';
import { RecipeWriter } from './recipe-writer.ts';
import { Recipes } from './recipes.ts';
import { Settings } from './settings.ts';
import { describeFailure } from './stage-messages.ts';
import { Usage } from './usage.ts';

const [folder = path.join(config.dataDir, 'probe-fotos'), wanted] = process.argv.slice(2);

/** Ends with a sentence instead of a stack trace. */
class Refusal extends Error {}

function findPhotos(): string[] {
  if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Refusal(`Den Ordner ${folder} gibt es nicht.`);
  const names = fs
    .readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map(({ name }) => name)
    .sort(new Intl.Collator('de', { numeric: true }).compare);
  if (names.length === 0 || names.length > MAX_PAGES) throw new Refusal(`In ${folder} liegen ${names.length} Dateien. Es müssen 1 bis ${MAX_PAGES} Fotos von einem Rezept sein.`);
  return names;
}

async function prepare(names: string[]): Promise<Buffer[]> {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'photos-'));
  const images: Buffer[] = [];
  try {
    for (const name of names) {
      const target = path.join(temporary, `${images.length}.webp`);
      try {
        await convertPhoto(path.join(folder, name), target);
      } catch (error) {
        if (error instanceof HttpError) throw new Refusal(`${name}: ${error.message}`);
        throw error;
      }
      const image = fs.readFileSync(target);
      const { width, height } = await sharp(image).metadata();
      console.log(`${name}: ${width} x ${height} Pixel, ${Math.round(image.length / 1024)} KB, etwa ${imageTokens(width, height)} Token`);
      images.push(image);
    }
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
  return images;
}

const { db } = openDatabase(config.dataDir, config.migrationsDir);
const recipes = new Recipes(db, Date.now);
const writer = new RecipeWriter(
  new Claude({ ...config.claude, usage: new Usage(db, new Settings(db, Date.now), Date.now) }),
  readIngredientNames(),
  () => recipes.tags(),
);

try {
  if (writer.problem) throw new Refusal(`Das geht noch nicht. ${writer.problem}`);
  const images = await prepare(findPhotos());
  console.log(`\nProbe mit ${writer.claude.model}, bezahlt über euren Schlüssel. Einen Moment …`);
  const { result: reading, answer } = await writer.fromPhotos(images, null, undefined, 'trial');
  console.log(`\n=== Abschrift ===\n${reading.transcript}`);
  let { result } = reading;
  console.log(costLine(answer));
  if (!result) {
    console.log(`\nMehrere Rezepte gefunden: ${reading.choices.join(', ')}`);
    const choice = reading.choices.find((name) => wanted && textKey(name) === textKey(wanted));
    if (choice) {
      const second = await writer.fromPhotoText(reading.transcript, choice, null, undefined, 'trial');
      result = second.result;
      console.log(costLine(second.answer));
    } else console.log('Die App fragt jetzt, welches gemeint ist. Für die Probe den Namen in Anführungszeichen hinter den Ordner schreiben.');
  }
  if (result) {
    console.log('\n=== Rezept und Rückfragen ===');
    printRecipe(result);
  }
  console.log('\nEs wurde kein Rezept gespeichert. Vergleich die Mengen mit den Fotos.');
} catch (error) {
  if (error instanceof Refusal) console.log(error.message);
  else if (error instanceof StageError) console.log(`\nNicht geklappt (${error.code}): ${describeFailure(error.code, 'photos')}`);
  else throw error;
  process.exitCode = 1;
}
db.close();
