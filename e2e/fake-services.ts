// Stands in for Whisper, for the paid API of Claude and for the services that deliver notifications. Everything here is invented.
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import sharp from 'sharp';
import { PAGE, pageRecipe, readRequest, sendAnswer } from '../server/test/claude-helpers.ts';
import { ANSWERS } from '../server/test/picture-answers.ts';

const said =
  'Also, heute gibt es Mondeier. Du nimmst vier Eier und schlägst sie in die Pfanne. Dann streust du Cheyenne-Pfeffer und Schnittlauch drüber.';

const heard = {
  title: 'Mondeier',
  titleWasSaid: true,
  description: null,
  minutes: null,
  portions: null,
  tags: ['Schnell'],
  ingredients: [
    { name: 'Eier', amount: 4, unit: 'Stück', quote: 'vier Eier' },
    { name: 'Cayennepfeffer', amount: null, unit: 'g', quote: null },
    { name: 'Schnittlauch', amount: null, unit: 'g', quote: null },
  ],
  steps: [
    { text: 'Die Eier in die Pfanne schlagen.', quote: 'Du nimmst vier Eier und schlägst sie in die Pfanne.', ingredients: [{ index: 0, share: 1 }] },
    {
      text: 'Cayennepfeffer und Schnittlauch darüberstreuen.',
      quote: 'Dann streust du Cheyenne-Pfeffer und Schnittlauch drüber.',
      ingredients: [{ index: 1, share: 1 }, { index: 2, share: 1 }],
    },
  ],
  corrections: [{ heard: 'Cheyenne-Pfeffer', understood: 'Cayennepfeffer' }],
  questions: [],
};

interface Written {
  title: string;
  description: string;
  ingredients: { name: string; amount: number | null; unit: string }[];
  steps: { text: string }[];
}

/** Capitals and full stops, just enough to see that something has changed. */
function tidy({ title, description, ingredients, steps }: Written) {
  const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  return {
    title: title ? null : 'Ohne Namen',
    description,
    minutes: null,
    ingredients: ingredients.map((ingredient, from) => ({ ...ingredient, name: capital(ingredient.name), from, quote: null })),
    steps: steps.map(({ text }, from) => ({ from: [from], text: text && `${capital(text).replace(/\.$/, '')}.`, ingredients: [{ index: 0, share: null }] })),
  };
}

/** The colour of the first photo decides: blue has two recipes, green none, everything else one. */
async function read(photo: string | undefined, { wanted }: { wanted?: string }) {
  if (!photo) return pageRecipe({ title: wanted });
  const { channels } = await sharp(Buffer.from(photo, 'base64')).stats();
  const [red, green, blue] = channels.map(({ mean }) => mean) as [number, number, number];
  if (blue > red + 60) return { pages: [`${PAGE}\n\nSternsuppe`], recipes: ['Mondfladen', 'Sternsuppe'] };
  if (green > red + 60) return { pages: ['Einkaufen: Batterien'], recipes: [] };
  return pageRecipe();
}

/** What was sent to which phone. */
const delivered: { endpoint: string; message: unknown }[] = [];

http
  .createServer(async (req, res) => {
    if (req.url === '/health') return res.end(JSON.stringify({ status: 'ok', loaded: false, busy: false }));
    if (req.url === '/push') {
      if (req.method === 'GET') return res.end(JSON.stringify(delivered));
      delivered.push({ endpoint: String(req.headers['x-endpoint']), message: JSON.parse(decodeURIComponent(String(req.headers['x-message']))) });
      return res.writeHead(201).end();
    }
    if (req.url?.startsWith('/v1/messages')) {
      const { messages, system, images } = await readRequest(req);
      const content = JSON.parse(messages[0]!.content) as Written & { transcript?: string; wanted?: string };
      // The words of a test decide what happens, so that tests do not get in each other's way.
      if (JSON.stringify(content).includes('überlastet')) return sendAnswer(res, { status: 400, type: 'invalid_request_error' });
      const until = sleep(Number(process.env.PAUSE ?? 1200));
      if (system.includes('Rezeptseite')) return sendAnswer(res, { data: await read(images[0]?.data, content), until });
      if (system.includes('Bausteine')) return sendAnswer(res, { data: Object.entries(ANSWERS).find(([name]) => content.title.includes(name))?.[1] ?? ANSWERS['Pizza Margherita'], until });
      return sendAnswer(res, { data: content.transcript === undefined ? tidy(content) : heard, until });
    }
    let size = 0;
    for await (const chunk of req) size += (chunk as Buffer).length;
    const send = (event: object) => res.write(`${JSON.stringify(event)}\n`);
    send({ type: 'waiting' });
    for (const done of [2, 5, 8]) {
      send({ type: 'progress', done, duration: 10, seconds: done / 10 });
      await sleep(200);
    }
    if (size < 100) send({ type: 'error', code: 'unreadable' });
    else send({ type: 'result', text: said, duration: 10, seconds: 1 });
    res.end();
  })
  .listen(Number(process.env.PORT), '127.0.0.1');
