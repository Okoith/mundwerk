/*
 * Lets Claude paint the ten dishes of design/illustrationen/probelauf/ for real. Costs
 * money, so it only runs by hand and never in tests:
 *
 *   docker compose exec app node server/src/probe-pictures.ts
 *
 * Puts a sheet with all pictures and a file with all answers into the data folder and
 * changes no recipe. The costs count for the month in the administration.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RecipeContent } from '../../shared/recipe.ts';
import { UNITS, type Unit } from '../../shared/amounts.ts';
import { type Answer, Claude } from './claude.ts';
import { config } from './config.ts';
import { openDatabase } from './db.ts';
import { StageError } from './errors.ts';
import { Painter, render } from './painter.ts';
import { drawOverview } from './picture-overview.ts';
import { Settings } from './settings.ts';
import { describePainting } from './stage-messages.ts';
import { Usage } from './usage.ts';

type Dish = Pick<RecipeContent, 'title' | 'ingredients' | 'steps'>;

/** "500 g Mehl", "Salz". */
function dish(title: string, ingredients: string, ...steps: string[]): Dish {
  return {
    title,
    ingredients: ingredients.split(', ').map((text) => {
      const [, amount, unit, name] = /^(\d+) (\S+) (.+)$/.exec(text) ?? [];
      return amount && (UNITS as readonly string[]).includes(unit!) ? { amount: Number(amount), unit: unit as Unit, name: name! } : { amount: null, unit: 'g' as Unit, name: text };
    }),
    steps: steps.map((text) => ({ text, imageId: null, ingredients: [] })),
  };
}

const DISHES = [
  dish('Lasagne', '500 g Hackfleisch, 800 g Tomaten, 12 Stück Lasagneplatten, 500 ml Milch, 40 g Butter, 40 g Mehl, 200 g geriebener Käse, Basilikum', 'Hackfleisch anbraten, Tomaten dazugeben und 30 Minuten köcheln.', 'Aus Butter, Mehl und Milch eine helle Soße rühren.', 'Alles in eine Auflaufform schichten, Käse darüberstreuen und 40 Minuten backen, bis die Kruste goldbraun ist. Mit Basilikum servieren.'),
  dish('Linseneintopf', '300 g Tellerlinsen, 3 Stück Möhren, 400 g Kartoffeln, 4 Stück Wiener Würstchen, 1 Bund Petersilie, 1 l Brühe', 'Möhren in Scheiben und Kartoffeln in Würfel schneiden.', 'Mit Linsen und Brühe 40 Minuten kochen.', 'Würstchen in Scheiben dazugeben und mit Petersilie bestreuen.'),
  dish('Schnitzel mit Bratkartoffeln', '4 Stück Schweineschnitzel, 2 Stück Eier, 150 g Semmelbrösel, 800 g Kartoffeln, 1 Stück Zitrone, Petersilie', 'Kartoffeln in Scheiben goldbraun braten.', 'Schnitzel panieren und ausbacken.', 'Mit Zitronenscheiben und Petersilie anrichten.'),
  dish('Käsekuchen', '200 g Mehl, 100 g Butter, 750 g Quark, 150 g Zucker, 4 Stück Eier', 'Aus Mehl und Butter einen Mürbeteig kneten und eine Springform auslegen.', 'Quark, Zucker und Eier verrühren und einfüllen.', '60 Minuten backen und auskühlen lassen.'),
  dish('Griechischer Salat', '1 Stück Gurke, 4 Stück Tomaten, 200 g Feta, 100 g schwarze Oliven, 1 Stück rote Zwiebel, 4 EL Olivenöl, Oregano', 'Gurke in Scheiben, Tomaten in Spalten und Zwiebel in Ringe schneiden.', 'Mit Oliven mischen, Feta in Würfeln darübergeben, mit Öl und Oregano würzen.'),
  dish('Shakshuka', '800 g gehackte Tomaten, 2 Stück Paprika, 4 Stück Eier, 1 Stück Zwiebel, 50 g Feta, Petersilie', 'Zwiebel und Paprika in Streifen in der Pfanne anbraten, Tomaten dazugeben.', 'Vier Mulden formen, die Eier hineinschlagen und stocken lassen.', 'Mit Feta und Petersilie bestreut in der Pfanne servieren.'),
  dish('Spaghetti Bolognese', '500 g Spaghetti, 400 g Rinderhackfleisch, 800 g Tomaten, 1 Stück Zwiebel, 50 g Parmesan, Basilikum', 'Hackfleisch mit Zwiebel anbraten, Tomaten dazugeben und lange köcheln.', 'Spaghetti kochen, die Soße daraufgeben und mit Parmesan und Basilikum servieren.'),
  dish('Pfannkuchen mit Beeren', '250 g Mehl, 500 ml Milch, 3 Stück Eier, 125 g Heidelbeeren, 125 g Himbeeren, 20 g Butter, Ahornsirup', 'Teig rühren und in Butter kleine Pfannkuchen backen.', 'Stapeln, mit Beeren und einem Stück Butter belegen und Ahornsirup darübergießen.'),
  dish('Pizza Margherita', '400 g Mehl, 250 ml Wasser, 200 g passierte Tomaten, 250 g Mozzarella, Basilikum', 'Teig kneten, gehen lassen und rund ausrollen.', 'Mit Tomaten bestreichen und mit Mozzarella belegen.', 'Sehr heiß backen und mit Basilikum belegen.'),
  dish('Rinderroulade mit Rotkohl und Klößen', '4 Stück Rinderrouladen, 4 Scheiben Speck, 4 Stück Gewürzgurken, 800 g Rotkohl, 8 Stück Kartoffelklöße, 500 ml Brühe', 'Rouladen füllen, rollen, mit Garn binden und anbraten.', 'In Brühe 90 Minuten schmoren und die Soße einkochen.', 'Mit Rotkohl und Klößen anrichten.'),
];

const { db } = openDatabase(config.dataDir, config.migrationsDir);
const painter = new Painter(new Claude({ ...config.claude, usage: new Usage(db, new Settings(db, Date.now), Date.now) }));

if (painter.problem) {
  console.log(`Das geht noch nicht. ${painter.problem}`);
  process.exitCode = 1;
} else {
  console.log(`Probe mit ${painter.claude.model}. Zehn Aufrufe, bezahlt über euren Schlüssel.\n`);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pictures-'));
  const entries: { name: string; picture: string | null }[] = [];
  const [target, answers] = ['bilder-probe.png', 'bilder-probe.json'].map((name) => path.join(config.dataDir, name)) as [string, string];
  /** Every answer as it came, also one that is of no use. */
  const kept: Record<string, unknown>[] = [];
  const keep = () => fs.writeFileSync(answers, `${JSON.stringify({ model: painter.claude.model, dishes: kept }, null, 2)}\n`);
  const total = { cost: 0, milliseconds: 0 };
  try {
    for (const [index, recipe] of DISHES.entries()) {
      const name = `${index + 1}. ${recipe.title}`;
      const entry: Record<string, unknown> = { name: recipe.title };
      kept.push(entry);
      const onAnswer = ({ data, tokens, cost, milliseconds }: Answer) => {
        total.cost += cost;
        total.milliseconds += milliseconds;
        // At once, it was paid for and may be gone after the next error.
        Object.assign(entry, { answer: data, tokens, cost: cost / 1e6, milliseconds });
        keep();
      };
      try {
        const { scene, answer } = await painter.compose(recipe, { userId: null, purpose: 'trial', key: recipe.title, onAnswer });
        entry.ground = scene.ground;
        keep();
        const small = path.join(folder, `${index}-small.webp`);
        await render(scene, path.join(folder, `${index}.webp`), small);
        entries.push({ name, picture: small });
        console.log(`✓ ${name}: ${answer.tokens.input} Token hinein, ${answer.tokens.output} heraus, ${(answer.cost / 1e6).toFixed(4)} $, ${(answer.milliseconds / 1000).toFixed(1)} s`);
        console.log(`  ${scene.ground.pattern} ${scene.ground.tone}, ${scene.vessel.kind}, ${scene.layers.map(({ block, count, place }) => `${block} ×${count} ${place}`).join(', ')}`);
      } catch (error) {
        if (!(error instanceof StageError)) throw error;
        entries.push({ name, picture: null });
        entry.error = error.code;
        keep();
        console.log(`✗ ${name}: ${error.code}, ${describePainting(error.code)}`);
        process.exitCode = 1;
      }
    }
    await drawOverview(entries, 5, target);
    console.log(`\nZusammen ${(total.cost / 1e6).toFixed(4)} $ und ${(total.milliseconds / 1000).toFixed(0)} s. Es wurde kein Rezept geändert.\nDie Übersicht liegt in ${target}, die Antworten in ${answers}.`);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
db.close();
