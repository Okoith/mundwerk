// What Claude may say about a picture, and how a picture is made of it. Claude never sends
// a drawing: only names and numbers from the lists below get in here, anything else is
// refused. The same scene always gives the same picture.
import { createHash } from 'node:crypto';
import { type Area, COVERS, type CoverName, MAINS, type MainName, scatter } from './picture-parts.ts';
import { PIECES, type Piece, type PieceName, type Random, box, circle, line, n, oval, path } from './picture-pieces.ts';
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

export interface Layer {
  block: CoverName | MainName | PieceName;
  tone: ToneName | 'own';
  count: (typeof COUNTS)[number];
  size: (typeof SIZES)[number];
  place: (typeof PLACES)[number];
}

export interface Scene {
  ground: { pattern: 'cloth' | 'wood'; tone: GroundTone };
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
  ground: object({ pattern: choice(['cloth', 'wood']), tone: choice(GROUND_TONES) }),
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

/** The API checks the schema as well, but nothing here relies on it. Null if no block fits. */
export function readScene(data: unknown): Scene | null {
  const { fits, ground, vessel, cutlery, layers } = readObject(data, ['fits', 'ground', 'vessel', 'cutlery', 'layers']);
  if (typeof fits !== 'boolean') throw new SceneError('fits is missing');
  if (!fits) return null;
  const { pattern, tone } = readObject(ground, ['pattern', 'tone']);
  const { kind, tone: dish, filling } = readObject(vessel, ['kind', 'tone', 'filling']);
  if (!Array.isArray(layers) || layers.length < 1 || layers.length > MAX_LAYERS) throw new SceneError('wrong number of layers');
  return {
    ground: { pattern: readChoice(pattern, ['cloth', 'wood'], 'pattern'), tone: readChoice(tone, GROUND_TONES, 'ground') },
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

function drawPieces(piece: Piece, layer: Layer, dish: Area, random: Random): string {
  const tone = TONES[layer.tone === 'own' ? piece.tone : layer.tone];
  const scale = SCALE[layer.size];
  const radius = piece.radius * scale;
  const area = areaOf(dish, layer.place);
  // Nothing hangs over the edge.
  const inside = { ...area, rx: Math.max(area.rx - radius * 0.8, 1), ry: Math.max(area.ry - radius * 0.8, 1) };
  // More than two layers of it would only be a waste of memory.
  const space = (area.isRound ? Math.PI : 4) * area.rx * area.ry;
  const count = Math.min(layer.count, Math.max(1, Math.ceil((2 * space) / (Math.PI * radius ** 2))));
  let places: [number, number][];
  if (layer.place === 'edge') {
    const shift = random() * 2 * Math.PI;
    places = Array.from({ length: count }, (_, index) => {
      const angle = shift + (index * 2 * Math.PI) / count;
      return [area.x + inside.rx * Math.cos(angle), area.y + inside.ry * Math.sin(angle)];
    });
  } else if (count === 1) places = [[area.x, area.y]];
  // Few things spread out, many lie side by side.
  else places = scatter(random, count, inside, Math.max(radius * 1.75, 0.8 * Math.sqrt(space / count)));
  // Further down in the picture is further in front.
  if (radius > 12) places.sort((a, b) => a[1] - b[1]);
  return places.map(([x, y]) => place(piece.draw(tone, random), x, y, piece.isUpright ? 0 : random() * 360, scale, Math.min(2 + radius * 0.13, 6))).join('');
}

/** Up to this many large parts next to each other: columns and rows. */
const GRIDS: [number, number, number][] = [[1, 1, 1], [2, 1, 2], [4, 2, 2], [6, 2, 3], [9, 3, 3], [12, 3, 4]];

function drawMains(name: MainName, layer: Layer, dish: Area, random: Random): string {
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
  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / columns);
    const inRow = row === rows - 1 || (row + 1) * columns > count ? count - row * columns : columns;
    const column = index - row * columns;
    const used = Math.ceil(count / columns);
    const x = area.x + (column - (inRow - 1) / 2) * 2 * w * squeeze;
    const y = area.y + (row - (used - 1) / 2) * 2 * h * squeeze;
    return place(main.draw(tone, random), x, y, (random() - 0.5) * (isRoundOne ? 40 : 18), scale, 6);
  }).join('');
}

function drawCutlery(kind: Scene['cutlery'], vessel: Scene['vessel']['kind']): string {
  // There is only room beside something round without a handle.
  if (kind === 'none' || !['plate', 'bowl', 'small-bowl', 'none'].includes(vessel)) return '';
  if (kind === 'fork') return put(34, 88, -6, 1, `<g fill="${SHADE}" opacity=".18" transform="translate(5 7)">${FORK}</g><g fill="#E8E0CF">${FORK}</g>`);
  return put(368, 70, 14, 1, `<g opacity=".2" transform="translate(5 7)">${oval(0, 0, 17, 25, SHADE)}${box(0, 80, 10, 120, 5, SHADE)}</g>${box(0, 80, 10, 124, 5, '#C9A06A')}${oval(0, 0, 17, 25, '#C9A06A')}${oval(0, 1, 11.5, 18, '#A97F4B')}`);
}
const FORK = '<rect x="-4" y="20" width="8" height="150" rx="4"/><path d="M-14 -30v34q0 20 14 20t14 -20v-34h-5v30h-6v-30h-6v30h-6v-30Z"/>';

/** The picture as SVG, 400 × 300. */
export function drawScene(scene: Scene): string {
  const random = seeded(JSON.stringify(scene));
  const { body, area } = drawVessel(scene.vessel);
  const layers = scene.layers.map((layer) => {
    if (layer.block in COVERS) {
      const cover = COVERS[layer.block as CoverName];
      return cover.draw(areaOf(area, layer.place), TONES[layer.tone === 'own' ? cover.tone : layer.tone], random);
    }
    if (layer.block in MAINS) return drawMains(layer.block as MainName, layer, area, random);
    return drawPieces(PIECES[layer.block as PieceName], layer, area, random);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">${drawGround(scene.ground)}${drawCutlery(scene.cutlery, scene.vessel.kind)}${body}${layers.join('')}</svg>`;
}
