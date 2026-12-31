// What Claude may say about a picture, and how a picture is made of it. Claude never sends
// a drawing: only names and numbers from the lists below get in here, anything else is
// refused. The same scene always gives the same picture.
import { createHash } from 'node:crypto';
import { type Area, COVERS, type CoverName, MAINS, type Main, type MainName, scatter } from './picture-parts.ts';
import { PIECES, type Piece, type PieceName, type Random, box, circle, line, n, oneOf, oval, path } from './picture-pieces.ts';
import { DISHES, DISH_TONES, type DishTone, GROUNDS, GROUND_TONES, type GroundTone, TONES, TONE_NAMES, type ToneName } from './picture-tones.ts';

export const COVER_NAMES = Object.keys(COVERS) as CoverName[];
export const MAIN_NAMES = Object.keys(MAINS) as MainName[];
export const PIECE_NAMES = Object.keys(PIECES) as PieceName[];
const BLOCK_NAMES = [...COVER_NAMES, ...MAIN_NAMES, ...PIECE_NAMES];

export const VESSELS = ['plate', 'bowl', 'small-bowl', 'pan', 'pot', 'baking-dish', 'baking-sheet', 'board', 'none'] as const;
export const PLACES = ['all', 'inner', 'middle', 'edge', 'left', 'right', 'top', 'bottom', 'top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export const SIZES = ['small', 'normal', 'large'] as const;
/** Structured outputs know no ranges, but lists of numbers. */
export const COUNTS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 45, 60, 100, 150] as const;
export const CUTLERY = ['none', 'fork', 'spoon'] as const;
export const MAX_LAYERS = 12;
const PATTERNS = ['cloth', 'wood'] as const;

export interface Layer {
  block: CoverName | MainName | PieceName;
  tone: ToneName | 'own';
  count: (typeof COUNTS)[number];
  size: (typeof SIZES)[number];
  place: (typeof PLACES)[number];
}

export interface Scene {
  ground: { pattern: (typeof PATTERNS)[number]; tone: GroundTone };
  vessel: { kind: (typeof VESSELS)[number]; tone: DishTone; filling: ToneName | 'none' };
  cutlery: (typeof CUTLERY)[number];
  /** From the bottom to the top. */
  layers: Layer[];
}

const object = (properties: Record<string, object>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const choice = (values: readonly (string | number)[], description?: string) => ({ enum: [...values], ...(description ? { description } : {}) });

/** See https://platform.claude.com/docs/en/build-with-claude/structured-outputs. */
export const SCENE_SCHEMA = object({
  fits: { type: 'boolean', description: 'false, wenn sich das Gericht mit diesen Bausteinen nicht erkennbar darstellen lässt.' },
  // Three fields and not a list, because the API cannot promise how long a list is.
  grounds: object(Object.fromEntries(['first', 'second', 'third'].map((name) => [name, object({ pattern: choice(PATTERNS), tone: choice(GROUND_TONES) })]))),
  vessel: object({ kind: choice(VESSELS), tone: choice(DISH_TONES), filling: choice(['none', ...TONE_NAMES], 'Farbe von Suppe, Soße oder Brei, die das Gefäß ganz füllt.') }),
  cutlery: choice(CUTLERY),
  layers: {
    type: 'array',
    description: `Von unten nach oben, höchstens ${MAX_LAYERS}.`,
    items: object({ block: choice(BLOCK_NAMES), tone: choice(['own', ...TONE_NAMES]), count: choice(COUNTS), size: choice(SIZES), place: choice(PLACES) }),
  },
});

/** Not usable. The reason is a fixed text and never repeats what was sent. */
export class SceneError extends Error {}

function readObject(value: unknown, keys: string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new SceneError('not an object');
  if (Object.keys(value).some((key) => !keys.includes(key))) throw new SceneError('unknown field');
  return value as Record<string, unknown>;
}

function readChoice<T extends string | number>(value: unknown, choices: readonly T[], field: string): T {
  if (!choices.includes(value as T)) throw new SceneError(`${field} is not on the list`);
  return value as T;
}

function readGround(value: unknown): Scene['ground'] {
  const { pattern, tone } = readObject(value, ['pattern', 'tone']);
  return { pattern: readChoice(pattern, PATTERNS, 'pattern'), tone: readChoice(tone, GROUND_TONES, 'ground') };
}

/**
 * One of the three that Claude finds fitting. First cloth or wood, then the tone: Claude
 * likes cloth so much that a plain choice of three would hardly ever show wood.
 */
function chooseGround(value: unknown, key: string): Scene['ground'] {
  const { first, second, third } = readObject(value, ['first', 'second', 'third']);
  const grounds = [first, second, third].map(readGround);
  const random = seeded(`ground ${key}`);
  const pattern = oneOf(random, PATTERNS);
  const ground = oneOf(random, grounds.filter((one) => one.pattern === pattern));
  // Every tone exists in both patterns.
  return ground ?? { ...oneOf(random, grounds), pattern };
}

/**
 * The API checks the schema as well, but nothing here relies on it. Null if no block fits.
 * The same key always gets the same ground. Kept scenes have only the chosen one, and so
 * have the answers from before there was a choice.
 */
export function readScene(data: unknown, key = ''): Scene | null {
  const { fits, ground, grounds, vessel, cutlery, layers } = readObject(data, ['fits', 'ground', 'grounds', 'vessel', 'cutlery', 'layers']);
  if (typeof fits !== 'boolean') throw new SceneError('fits is missing');
  if (ground !== undefined && grounds !== undefined) throw new SceneError('two kinds of ground');
  if (!fits) return null;
  const { kind, tone: dish, filling } = readObject(vessel, ['kind', 'tone', 'filling']);
  if (!Array.isArray(layers) || layers.length < 1 || layers.length > MAX_LAYERS) throw new SceneError('wrong number of layers');
  return {
    ground: ground === undefined ? chooseGround(grounds, key) : readGround(ground),
    vessel: { kind: readChoice(kind, VESSELS, 'vessel'), tone: readChoice(dish, DISH_TONES, 'dish'), filling: readChoice(filling, ['none', ...TONE_NAMES], 'filling') },
    cutlery: readChoice(cutlery, CUTLERY, 'cutlery'),
    layers: layers.map((layer) => {
      const { block, tone: own, count, size, place } = readObject(layer, ['block', 'tone', 'count', 'size', 'place']);
      return {
        block: readChoice(block, BLOCK_NAMES, 'block'),
        tone: readChoice(own, ['own', ...TONE_NAMES], 'tone'),
        count: readChoice(count, COUNTS, 'count'),
        size: readChoice(size, SIZES, 'size'),
        place: readChoice(place, PLACES, 'place'),
      };
    }),
  };
}

/** mulberry32: small, and the same on every computer. */
function seeded(text: string): Random {
  let state = createHash('sha256').update(text).digest().readUInt32LE(0);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  };
}

const SHADE = '#2B2018';
const [X, Y] = [200, 150];

function drawGround({ pattern, tone }: Scene['ground']): string {
  const [base, mark] = GROUNDS[tone][pattern];
  const all = `<rect width="400" height="300" fill="${base}"/>`;
  if (pattern === 'cloth') {
    const stripes = (count: number, draw: (at: number) => string) => Array.from({ length: count }, (_, index) => draw(index * 52)).join('');
    return `${all}<path d="${stripes(8, (at) => `M${at + 18} 0V300`)}${stripes(6, (at) => `M0 ${at + 20}H400`)}" stroke="${mark}" stroke-width="7" opacity=".55"/>`;
  }
  return all + Array.from({ length: 5 }, (_, index) => {
    const y = index * 60;
    return `<path d="M0 ${y}H400" stroke="${mark}" stroke-width="3"/>` + line(`M${20 + index * 37} ${y + 22}q60 -9 130 0t120 4M${120 - index * 20} ${y + 42}q70 8 150 0`, mark, 1.6, 'opacity=".7"');
  }).join('');
}

const round = (radius: number, x = X, y = Y + 1): Area => ({ x, y, rx: radius, ry: radius, isRound: true });

/** The vessel and the place inside. */
function drawVessel({ kind, tone, filling }: Scene['vessel']): { body: string; area: Area } {
  const [rim, edge] = DISHES[tone];
  const [dark, main] = filling === 'none' ? [undefined, undefined] : TONES[filling];
  const hollow = (radius: number, inside: string) =>
    circle(X, Y + 1, radius, inside) +
    path(`M${X - radius} ${Y + 1}A${radius} ${radius} 0 0 1 ${X + radius} ${Y + 1}A${radius} ${radius - 4} 0 0 0 ${X - radius} ${Y + 1}Z`, SHADE, 'opacity=".16"') +
    (main ? line(`M${n(X - radius * 0.76)} ${n(Y - radius * 0.3)}Q${n(X - radius * 0.35)} ${n(Y - radius * 0.86)} ${n(X + radius * 0.3)} ${n(Y - radius * 0.78)}`, TONES[filling as ToneName][2], 6, 'opacity=".45"') : '');
  const shadow = (radius: number) => circle(X + 9, Y + 13, radius + 2, SHADE, 'opacity=".22"');
  const dish = (radius: number, inside: string) => ({
    body: shadow(radius) + circle(X, Y, radius, edge) + circle(X - 2, Y - 3, radius - 3, rim) + circle(X, Y, radius - 15, edge) + hollow(radius - 19, inside),
    area: round(radius - 19),
  });
  switch (kind) {
    case 'plate':
      return dish(134, main ?? rim);
    case 'bowl':
      return dish(130, main ?? (tone === 'cream' ? '#F4E6CB' : rim));
    case 'small-bowl':
      return dish(104, main ?? (tone === 'cream' ? '#F4E6CB' : rim));
    case 'pan':
    case 'pot': {
      const metal = tone === 'cream' ? DISHES.dark : DISHES[tone];
      const [outer, inner] = metal;
      const handles =
        kind === 'pan'
          ? box(372, 156, 130, 30, 12, SHADE, 0, 'opacity=".2"') + box(365, 147, 130, 30, 12, '#5A3420') + box(313, 147, 26, 30, 5, outer)
          : box(80, 147, 44, 62, 18, inner) + box(320, 147, 44, 62, 18, inner) + box(80, 147, 24, 38, 11, SHADE, 0, 'opacity=".3"') + box(320, 147, 24, 38, 11, SHADE, 0, 'opacity=".3"');
      return { body: shadow(124) + handles + circle(X, Y, 124, outer) + circle(X, Y, 115, inner) + hollow(107, main ?? '#4A504E'), area: round(107) };
    }
    case 'baking-dish': {
      const [outer, inner] = tone === 'cream' ? DISHES.red : DISHES[tone];
      return {
        body: box(207, 162, 308, 218, 26, SHADE, 0, 'opacity=".22"') + box(200, 150, 342, 60, 20, inner) + box(200, 150, 308, 218, 26, outer) + box(200, 150, 284, 194, 16, inner) + box(200, 151, 276, 186, 14, main ?? dark ?? '#F4E6CB'),
        area: { x: 200, y: 151, rx: 126, ry: 82, isRound: false },
      };
    }
    case 'baking-sheet':
      return {
        body: box(206, 160, 356, 262, 18, SHADE, 0, 'opacity=".22"') + box(200, 150, 356, 262, 18, '#565D5B') + box(200, 150, 340, 246, 12, '#3A3F3E') + box(200, 150, 326, 232, 6, main ?? '#F4E9D3') + line('M52 60H348M52 240H348', '#E2D2B0', 2, main ? 'opacity="0"' : 'opacity=".7"'),
        area: { x: 200, y: 150, rx: 144, ry: 98, isRound: false },
      };
    case 'board':
      return {
        body: box(207, 160, 336, 232, 26, SHADE, 0, 'opacity=".22"') + box(200, 150, 336, 232, 26, '#A97F4B') + box(199, 148, 330, 226, 24, '#D3A467') + line('M52 90q90 -12 160 0t140 4M60 206q80 10 150 0t130 -6M70 150h40M300 150h44', '#B98A52', 2, 'opacity=".7"') + circle(342, 60, 9, '#8B5A33'),
        area: { x: 200, y: 150, rx: 140, ry: 92, isRound: false },
      };
    case 'none':
      return { body: '', area: round(126, X, Y) };
  }
}

/** Middle and reach, as parts of the whole dish. */
const SPOTS = {
  left: [-0.48, 0, 0.44, 0.74],
  right: [0.48, 0, 0.44, 0.74],
  top: [0, -0.42, 0.76, 0.48],
  bottom: [0, 0.48, 0.74, 0.44],
  'top-left': [-0.38, -0.38, 0.46, 0.46],
  'top-right': [0.38, -0.38, 0.46, 0.46],
  'bottom-left': [-0.38, 0.38, 0.46, 0.46],
  'bottom-right': [0.38, 0.38, 0.46, 0.46],
} as const;

/** The part of the dish that a layer may use. */
function areaOf({ x, y, rx, ry, isRound }: Area, place: Layer['place']): Area {
  if (place === 'all' || place === 'edge') return { x, y, rx: rx * 0.93, ry: ry * 0.93, isRound };
  if (place === 'inner') return { x, y, rx: rx * 0.76, ry: ry * 0.76, isRound };
  if (place === 'middle') return { x, y, rx: rx * 0.56, ry: ry * 0.56, isRound: true };
  const [dx, dy, wide, high] = SPOTS[place];
  return { x: x + dx * rx, y: y + dy * ry, rx: rx * wide, ry: ry * high, isRound: true };
}

const SCALE = { small: 0.75, normal: 1, large: 1.3 };

const put = (x: number, y: number, turn: number, scale: number, body: string, more = '') =>
  `<g transform="translate(${n(x)} ${n(y)})${turn ? ` rotate(${n(turn)})` : ''}${scale === 1 ? '' : ` scale(${Number(scale.toFixed(3))})`}"${more}>${body}</g>`;

/** The shadow falls the same way for all, however a thing is turned. */
const place = (drawn: { body: string; outline?: string }, x: number, y: number, turn: number, scale: number, height: number) =>
  (drawn.outline ? put(x + height * 0.6, y + height, turn, scale, drawn.outline.replaceAll('fill=""', `fill="${SHADE}"`).replaceAll('stroke=""', `stroke="${SHADE}"`), ' opacity=".24"') : '') + put(x, y, turn, scale, drawn.body);

/** Where a thing lies, and how far it reaches from there. For the tests. */
export interface Spot {
  block: Layer['block'];
  x: number;
  y: number;
  scale: number;
  reach: number;
}

/** Look wrong on top of each other. Everything else forms heaps, or melts together. */
const APART = new Set<PieceName>(['fried-eggs', 'egg-halves', 'dumplings', 'meatballs', 'meat-slices', 'ravioli', 'butter-pats', 'cream-dollops', 'scoops', 'lemon-slices', 'cookies', 'star-cookies', 'muffins', 'bread-rolls', 'bread-slices']);
/** Of two radiuses. Less than this is more than a slight overlap. */
const APART_ENOUGH = 0.86;

type Places = [number, number][];
function closest(places: Places): number {
  let least = Infinity;
  for (let a = 0; a < places.length; a += 1) for (let b = a + 1; b < places.length; b += 1) least = Math.min(least, (places[a]![0] - places[b]![0]) ** 2 + (places[a]![1] - places[b]![1]) ** 2);
  return Math.sqrt(least);
}

/** Pushes things away from each other until they are `gap` apart or there is no more room. */
function spread(places: Places, gap: number, hold: (x: number, y: number) => [number, number]): Places {
  const moved = places.map(([x, y]) => hold(x, y));
  for (let round = 0; round < 40 && closest(moved) < gap - 0.5; round += 1) {
    for (let a = 0; a < moved.length; a += 1) {
      for (let b = a + 1; b < moved.length; b += 1) {
        const [dx, dy] = [moved[b]![0] - moved[a]![0], moved[b]![1] - moved[a]![1]];
        if (dx * dx + dy * dy >= gap * gap) continue;
        const distance = Math.sqrt(dx * dx + dy * dy);
        // In the very same place there is no direction, so any will do.
        const [ux, uy] = distance > 0.01 ? [dx / distance, dy / distance] : [Math.cos(a + b), Math.sin(a + b)];
        const push = (gap - distance) / 2 + 0.1;
        moved[a] = hold(moved[a]![0] - ux * push, moved[a]![1] - uy * push);
        moved[b] = hold(moved[b]![0] + ux * push, moved[b]![1] + uy * push);
      }
    }
  }
  return moved;
}

/** Back into the area, on the shortest way for something round. */
function holdIn({ x, y, rx, ry, isRound }: Area): (px: number, py: number) => [number, number] {
  return (px, py) => {
    if (!isRound) return [Math.min(Math.max(px, x - rx), x + rx), Math.min(Math.max(py, y - ry), y + ry)];
    const far = Math.hypot((px - x) / rx, (py - y) / ry);
    return far <= 1 ? [px, py] : [x + (px - x) / far, y + (py - y) / far];
  };
}

const shrink = (area: Area, by: number): Area => ({ ...area, rx: Math.max(area.rx - by, 1), ry: Math.max(area.ry - by, 1) });
/** How far a thing reaches at most, see "reach" in picture-pieces.ts. */
const reachOf = (piece: Piece) => piece.reach ?? piece.radius * 1.2;

interface Drawing {
  body: string;
  spots: Spot[];
}

/** `rim` is the edge of the large part below, if everything has to stay on it. */
function drawPieces(name: PieceName, layer: Layer, dish: Area, random: Random, thinner: number, rim?: Area): Drawing {
  const piece: Piece = PIECES[name];
  const tone = TONES[layer.tone === 'own' ? piece.tone : layer.tone];
  let scale = SCALE[layer.size] * (piece.radius >= LARGE ? thinner : 1);
  if (rim) scale = Math.min(scale, (0.65 * Math.min(rim.rx, rim.ry)) / reachOf(piece));
  const area = areaOf(dish, layer.place);
  const isApart = APART.has(name);
  // Nothing hangs over the edge.
  const room = () => shrink(area, piece.radius * scale * 0.8);
  const hold = () => {
    const [inside, onTop] = [holdIn(room()), rim ? holdIn(shrink(rim, reachOf(piece) * scale)) : undefined];
    return (x: number, y: number): [number, number] => (onTop ? onTop(...inside(x, y)) : inside(x, y));
  };
  // More than two layers of it would only be a waste of memory.
  const space = (area.isRound ? Math.PI : 4) * area.rx * area.ry;
  const most = Math.max(1, Math.ceil((2 * space) / (Math.PI * (piece.radius * scale) ** 2)));
  const count = isApart ? layer.count : Math.min(layer.count, most);
  let places: Places;
  if (layer.place === 'edge') {
    const inside = room();
    const shift = random() * 2 * Math.PI;
    places = Array.from({ length: count }, (_, index) => {
      const angle = shift + (index * 2 * Math.PI) / count;
      return [area.x + inside.rx * Math.cos(angle), area.y + inside.ry * Math.sin(angle)];
    });
  } else if (count === 1) places = [[area.x, area.y]];
  // Few things spread out, many lie side by side.
  else places = scatter(random, count, room(), Math.max(piece.radius * scale * 1.75, 0.8 * Math.sqrt(space / count)));
  if (rim) places = places.map(([x, y]) => hold()(x, y));
  if (isApart) {
    const gap = () => 2 * piece.radius * scale * APART_ENOUGH;
    // No arrangement gets more than this into the area, so nothing larger has to be tried.
    if (closest(places) < gap() - 0.5) scale = Math.min(scale, Math.sqrt((0.85 * space) / (Math.PI * count)) / (piece.radius * APART_ENOUGH));
    // First they move, then they get smaller. None is left out.
    while (closest(places) < gap() - 0.5) {
      places = spread(places, gap(), hold());
      if (closest(places) < gap() - 0.5) scale *= 0.95;
    }
  }
  const radius = piece.radius * scale;
  // Further down in the picture is further in front.
  if (radius > 12) places.sort((a, b) => a[1] - b[1]);
  return {
    body: places.map(([x, y]) => place(piece.draw(tone, random), x, y, piece.isUpright ? 0 : random() * 360, scale, Math.min(2 + radius * 0.13, 6))).join(''),
    spots: places.map(([x, y]) => ({ block: name, x, y, scale, reach: reachOf(piece) * scale })),
  };
}

/** Up to this many large parts next to each other: columns and rows. */
const GRIDS: [number, number, number][] = [[1, 1, 1], [2, 1, 2], [4, 2, 2], [6, 2, 3], [9, 3, 3], [12, 3, 4]];

function drawMains(name: MainName, layer: Layer, dish: Area, random: Random): Drawing {
  const main = MAINS[name];
  const tone = TONES[layer.tone === 'own' ? main.tone : layer.tone];
  const area = areaOf(dish, layer.place);
  const isRoundOne = ['cakes', 'pizzas', 'pancakes', 'flatbreads', 'waffles', 'burgers'].includes(name);
  const count = Math.min(layer.count, 12);
  const [, columns, rows] = GRIDS.find(([most]) => count <= most)!;
  const [w, h] = [area.rx / columns, area.ry / rows];
  // Long things need less height than width.
  const fit = count === 1 ? Math.min(area.rx, area.ry * (isRoundOne ? 1 : 1.5)) : Math.min(w * 1.02, h * (isRoundOne ? 1.02 : 1.9));
  const scale = (fit / 100) * (count === 1 && layer.place === 'all' && layer.size === 'large' ? 1.08 : layer.size === 'large' ? 1.15 : SCALE[layer.size]);
  const squeeze = area.isRound && count > 2 ? 0.86 : 1;
  const spots: Spot[] = [];
  const body = Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / columns);
    const inRow = row === rows - 1 || (row + 1) * columns > count ? count - row * columns : columns;
    const column = index - row * columns;
    const used = Math.ceil(count / columns);
    const x = area.x + (column - (inRow - 1) / 2) * 2 * w * squeeze;
    const y = area.y + (row - (used - 1) / 2) * 2 * h * squeeze;
    spots.push({ block: name, x, y, scale, reach: 100 * scale });
    return place(main.draw(tone, random), x, y, (random() - 0.5) * (isRoundOne ? 40 : 18), scale, 6);
  }).join('');
  return { body, spots };
}

/** From this radius on a piece counts as large. Lentils, peas and herbs are smaller. */
const LARGE = 11;
/** What large pieces may hide of a soup, as a share of it. */
const HIDDEN = 0.3;
/** A salad may well have a colour below, but nobody has to see that. */
const SALAD = new Set<Layer['block']>(['salad-leaves', 'cucumber-slices']);

const isSoup = ({ vessel, layers }: Scene) =>
  ['bowl', 'small-bowl', 'pot'].includes(vessel.kind) && (vessel.filling !== 'none' || (layers.some(({ block }) => block === 'lentils') && !layers.some(({ block }) => block in MAINS))) && !layers.some(({ block }) => SALAD.has(block));

/** How much smaller large pieces have to be, so that the soup below can still be seen. */
function thinning({ layers }: Scene, dish: Area): number {
  const hidden = layers.reduce((sum, { block, count, size }) => {
    const radius = block in PIECES ? PIECES[block as PieceName].radius : 0;
    // Hardly anything is as round as its radius says.
    return radius >= LARGE ? sum + count * Math.PI * (radius * SCALE[size]) ** 2 * 0.8 : sum;
  }, 0);
  return Math.min(1, Math.sqrt((HIDDEN * Math.PI * dish.rx * dish.ry) / hidden));
}

/**
 * A pizza is the dish and not a part of it. These fill the vessel whatever Claude says
 * about their size, and what comes later lies on them and not on the vessel. As parts of
 * their reach: the middle of the top, how far the topping goes, and how far the edge.
 */
const BASES: Partial<Record<MainName, { y: number; top: [number, number]; rim: [number, number] }>> = {
  pizzas: { y: 0, top: [0.82, 0.82], rim: [0.95, 0.95] },
  cakes: { y: 0, top: [0.9, 0.9], rim: [0.98, 0.98] },
  pancakes: { y: -0.08, top: [0.82, 0.78], rim: [0.85, 0.81] },
  flatbreads: { y: 0, top: [0.86, 0.79], rim: [0.9, 0.83] },
  omelettes: { y: -0.17, top: [0.76, 0.42], rim: [0.8, 0.46] },
};

/** The only large part, if it is one of these. Bread beside a soup is not the dish. */
function findBase(scene: Scene): Layer | undefined {
  const [main, ...others] = scene.layers.filter(({ block }) => block in MAINS);
  return main && others.length === 0 && main.count === 1 && main.block in BASES && !isSoup(scene) ? main : undefined;
}

/** Boards and tins are rectangles, there is some more room up and down. */
const fill = (dish: Area): Area => (dish.isRound ? dish : { ...dish, rx: dish.rx * 1.12, ry: dish.ry * 1.12 });

function drawCutlery(kind: Scene['cutlery'], vessel: Scene['vessel']['kind']): string {
  // There is only room beside something round without a handle.
  if (kind === 'none' || !['plate', 'bowl', 'small-bowl', 'none'].includes(vessel)) return '';
  if (kind === 'fork') return put(34, 88, -6, 1, `<g fill="${SHADE}" opacity=".18" transform="translate(5 7)">${FORK}</g><g fill="#E8E0CF">${FORK}</g>`);
  return put(368, 70, 14, 1, `<g opacity=".2" transform="translate(5 7)">${oval(0, 0, 17, 25, SHADE)}${box(0, 80, 10, 120, 5, SHADE)}</g>${box(0, 80, 10, 124, 5, '#C9A06A')}${oval(0, 0, 17, 25, '#C9A06A')}${oval(0, 1, 11.5, 18, '#A97F4B')}`);
}
const FORK = '<rect x="-4" y="20" width="8" height="150" rx="4"/><path d="M-14 -30v34q0 20 14 20t14 -20v-34h-5v30h-6v-30h-6v30h-6v-30Z"/>';

/** The picture, and where everything in it lies, layer by layer. */
export function arrange(scene: Scene): { svg: string; spots: Spot[][]; top: Area | undefined } {
  const random = seeded(JSON.stringify(scene));
  const { body, area } = drawVessel(scene.vessel);
  const base = findBase(scene);
  const isStew = isSoup(scene);
  const thinner = isStew ? thinning(scene, area) : 1;
  let top: { area: Area; rim: Area } | undefined;
  let isCut = false;
  const layers = scene.layers.map((layer): Drawing => {
    const { block } = layer;
    // A second set of lines would cross the ones that are there.
    if (block === 'cuts' && isCut) return { body: '', spots: [] };
    if (block in MAINS && (MAINS[block as MainName] as Main).isCut) isCut = true;
    // The top of a pizza ends before its edge, so there is no edge left to keep free.
    if (top && layer.place === 'inner') layer = { ...layer, place: 'all' };
    if (block in COVERS) {
      const cover = COVERS[block as CoverName];
      return { body: cover.draw(areaOf(top?.area ?? area, layer.place), TONES[layer.tone === 'own' ? cover.tone : layer.tone], random), spots: [] };
    }
    // In one heap they would hide the middle of a soup, however small they are.
    if (isStew && layer.count > 1 && ['inner', 'middle'].includes(layer.place)) layer = { ...layer, place: 'all' };
    if (block in PIECES) return drawPieces(block as PieceName, layer, top?.area ?? area, random, thinner, top?.rim);
    if (layer !== base) return drawMains(block as MainName, layer, area, random);
    const drawn = drawMains(block as MainName, { ...layer, place: 'all', size: 'normal' }, fill(area), random);
    const { x, y, reach } = drawn.spots[0]!;
    const part = BASES[block as MainName]!;
    const on = ([wide, high]: [number, number]): Area => ({ x, y: y + part.y * reach, rx: wide * reach, ry: high * reach, isRound: true });
    top = { area: on(part.top), rim: on(part.rim) };
    return drawn;
  });
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">${drawGround(scene.ground)}${drawCutlery(scene.cutlery, scene.vessel.kind)}${body}${layers.map((layer) => layer.body).join('')}</svg>`,
    spots: layers.map((layer) => layer.spots),
    top: top?.rim,
  };
}

/** The picture as SVG, 400 × 300. */
export const drawScene = (scene: Scene): string => arrange(scene).svg;
