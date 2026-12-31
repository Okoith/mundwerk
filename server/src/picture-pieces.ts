// Small things that are scattered over a dish. Every one is drawn around 0/0 and as large as
// it lies in a plate with a radius of 115. Shapes from design/illustrationen/probelauf/bausteine.py.
import type { Tone, ToneName } from './picture-tones.ts';

/** Returns the same numbers for the same picture. */
export type Random = () => number;

export interface Drawn {
  body: string;
  /** Outline for the shadow, without a colour. Flat things have none. */
  outline?: string;
}

export interface Piece {
  tone: ToneName;
  /** About how far it reaches from its middle. Keeps the pieces apart. */
  radius: number;
  /** How far its last tip is from its middle, if that is much more than the radius. */
  reach?: number;
  /** Lies as it is, because its light comes from above. */
  isUpright?: boolean;
  draw(tone: Tone, random: Random): Drawn;
}

export const between = (random: Random, low: number, high: number) => low + (high - low) * random();
export const oneOf = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
/** Short and without "-0". */
export const n = (value: number) => String(Number(value.toFixed(1)) || 0);

export const circle = (x: number, y: number, r: number, fill: string, more = '') => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}"${more && ` ${more}`}/>`;
export const oval = (x: number, y: number, a: number, b: number, fill: string, turn = 0, more = '') =>
  `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(a)}" ry="${n(b)}" fill="${fill}"${turn ? ` transform="rotate(${n(turn)} ${n(x)} ${n(y)})"` : ''}${more && ` ${more}`}/>`;
/** Around its middle, not from its corner. */
export const box = (x: number, y: number, w: number, h: number, r: number, fill: string, turn = 0, more = '') =>
  `<rect x="${n(x - w / 2)}" y="${n(y - h / 2)}" width="${n(w)}" height="${n(h)}" rx="${n(r)}" fill="${fill}"${turn ? ` transform="rotate(${n(turn)} ${n(x)} ${n(y)})"` : ''}${more && ` ${more}`}/>`;
export const path = (d: string, fill: string, more = '') => `<path d="${d}" fill="${fill}"${more && ` ${more}`}/>`;
export const line = (d: string, stroke: string, width: number, more = '') =>
  `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"${more && ` ${more}`}/>`;
/** A lump: corners at random distances, rounded by a thick line. */
export function lump(random: Random, a: number, b: number, fill: string, corners = 7, round = 8): string {
  const points = Array.from({ length: corners }, (_, index) => {
    const angle = (index * 2 * Math.PI) / corners;
    return `${n(between(random, 0.7, 1) * a * Math.cos(angle))},${n(between(random, 0.7, 1) * b * Math.sin(angle))}`;
  });
  return `<polygon points="${points.join(' ')}" fill="${fill}" stroke="${fill}" stroke-width="${round}" stroke-linejoin="round"/>`;
}

export const leafShape = 'M0 -18C13 -10 13 9 0 18C-13 9 -13 -10 0 -18Z';
export const leaf = ([dark, main, light]: Tone): string =>
  path(leafShape, main) + path('M0 -18C13 -10 13 9 0 18Z', dark, 'opacity=".35"') + line('M0 -13V22M0 -4l6 -5M0 -4l-6 -5M0 5l6 -5M0 5l-6 -5', light, 1.6);

const turned = (x: number, y: number, turn: number, scale: number, body: string) => `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(turn)}) scale(${scale})">${body}</g>`;
const around = (count: number, draw: (angle: number) => string) => Array.from({ length: count }, (_, index) => draw((index * 2 * Math.PI) / count)).join('');

const disc = (draw: Piece['draw'], radius: number, tone: ToneName, outline = circle(0, 0, radius, '')): Piece => ({ tone, radius, draw: (own, random) => ({ body: draw(own, random).body, outline }) });

export const PIECES = {
  // Vegetables
  'carrot-slices': disc(([dark, main, light]) => ({ body: circle(0, 0, 11, main) + circle(0, 0, 5.5, light) + circle(0, 0, 2, dark, 'opacity=".5"') }), 11, 'orange'),
  'cucumber-slices': disc(([dark, , light]) => ({ body: oval(0, 0, 17, 16, dark) + oval(0, 0, 14.5, 13.5, light) + around(6, (a) => oval(7 * Math.cos(a), 6.5 * Math.sin(a), 1.8, 1.1, '#FFFFFF', (a * 180) / Math.PI, 'opacity=".8"')) }), 16, 'lime'),
  'tomato-wedges': {
    tone: 'tomato',
    radius: 18,
    draw: ([dark, main]) => ({
      outline: path('M-19 -6A20 20 0 0 0 19 -6Z', ''),
      body: path('M-19 -6A20 20 0 0 0 19 -6Z', dark) + path('M-16 -5A17 17 0 0 0 16 -5Z', main) + oval(-5, 1, 2.5, 1.6, '#F8D98C') + oval(5, 1, 2.5, 1.6, '#F8D98C'),
    }),
  },
  'tomato-slices': disc(([dark, main, light]) => ({ body: circle(0, 0, 18, dark) + circle(0, 0, 16, light) + around(5, (a) => oval(8.5 * Math.cos(a), 8.5 * Math.sin(a), 5, 3.4, main, (a * 180) / Math.PI) + circle(9 * Math.cos(a), 9 * Math.sin(a), 1.2, '#F8D98C')) }), 18, 'tomato'),
  'cherry-tomatoes': { tone: 'tomato', radius: 12, isUpright: true, draw: ([dark, main, light]) => ({ outline: circle(0, 0, 12, ''), body: circle(0, 0, 12, dark) + circle(-0.7, -0.7, 10.8, main) + oval(-4, -5, 3.4, 2.2, light, -35) + around(5, (a) => line(`M0 0L${n(5 * Math.cos(a + 0.3))} ${n(5 * Math.sin(a + 0.3))}`, '#5E7A33', 1.8)) }) },
  'onion-rings': { tone: 'purple', radius: 15, draw: ([, , light]) => ({ body: line('M-15 0a15 13 0 0 1 30 0', light, 4) + line('M-11 0a11 9 0 0 1 22 0', '#F3DCE8', 3) }) },
  'onion-cubes': { tone: 'cream', radius: 6, draw: ([dark, main, light]) => ({ body: box(0.6, 1, 10, 9, 2, dark) + box(0, 0, 9.5, 8.5, 2, main) + box(-1, -1, 5, 4, 1.5, light) }) },
  'pepper-strips': { tone: 'red', radius: 16, reach: 21, draw: ([dark, main, light], random) => {
    const bend = between(random, -16, 16);
    return { outline: line(`M-16 0Q0 ${n(bend)} 16 0`, '', 8), body: line(`M-16 0Q0 ${n(bend)} 16 0`, dark, 8) + line(`M-16 -0.8Q0 ${n(bend - 0.8)} 16 -0.8`, main, 6) + line(`M-11 -2Q0 ${n(bend * 0.8 - 2)} 11 -2`, light, 1.6) };
  } },
  'mushroom-slices': { tone: 'toast', radius: 16, draw: ([dark, main]) => ({ outline: path('M-17 2C-17 -18 17 -18 17 2C13 6 7 4 5 4V14C5 18 -5 18 -5 14V4C-7 4 -13 6 -17 2Z', ''), body: path('M-17 2C-17 -18 17 -18 17 2C13 6 7 4 5 4V14C5 18 -5 18 -5 14V4C-7 4 -13 6 -17 2Z', main) + path('M-14 1C-13 -13 13 -13 14 1C10 3 6 1 3 1V13C3 15 -3 15 -3 13V1C-6 1 -10 3 -14 1Z', '#FBF0DA') + line('M-10 0Q-5 -5 0 -1Q5 -5 10 0', dark, 1.8) }) },
  'broccoli': { tone: 'green', radius: 18, isUpright: true, draw: ([dark, main, light], random) => ({
    outline: circle(0, -2, 17, ''),
    body: path('M-5 4L-4 19Q0 22 4 19L5 4Z', '#A9BB62') + [[-10, 1], [10, 1], [-6, -10], [7, -9], [0, -1]].map(([x, y]) => circle(x! + 0.8, y! + 1.5, 9, dark) + circle(x!, y!, 8.6, main)).join('') + Array.from({ length: 12 }, () => circle(between(random, -14, 14), between(random, -14, 5), 1.7, light)).join(''),
  }) },
  'cauliflower': { tone: 'cream', radius: 18, isUpright: true, draw: ([dark, main, light], random) => ({
    outline: circle(0, -2, 17, ''),
    body: path('M-5 4L-4 18Q0 21 4 18L5 4Z', '#D3E3A6') + [[-10, 1], [10, 1], [-6, -10], [7, -9], [0, -1]].map(([x, y]) => circle(x! + 0.8, y! + 1.5, 9, dark) + circle(x!, y!, 8.6, main)).join('') + Array.from({ length: 12 }, () => circle(between(random, -14, 14), between(random, -14, 5), 1.8, light)).join(''),
  }) },
  'green-beans': { tone: 'green', radius: 24, reach: 35, draw: ([dark, main, light], random) => {
    const bend = between(random, -9, 9);
    return { outline: line(`M-30 0Q0 ${n(bend)} 30 0`, '', 7), body: line(`M-30 0Q0 ${n(bend)} 30 0`, dark, 7.5) + line(`M-29 -0.6Q0 ${n(bend - 0.6)} 29 -0.6`, main, 5.5) + line(`M-20 -1.6Q0 ${n(bend * 0.8 - 1.6)} 14 -1.6`, light, 1.3) };
  } },
  'asparagus': { tone: 'lime', radius: 40, reach: 66, draw: ([dark, main, light]) => ({ outline: box(0, 0, 120, 12, 6, ''), body: box(0, 0, 120, 12, 6, dark) + box(-1, -1, 116, 9, 4.5, main) + path('M36 -6C50 -9 62 -5 66 0C62 5 50 9 36 6Z', dark) + [-34, -12, 10].map((x) => path(`M${x} -4l8 4l-8 4Z`, dark, 'opacity=".6"')).join('') + line('M-52 -2H24', light, 1.5) }) },
  'corn': { tone: 'yellow', radius: 6, draw: ([dark, main, light]) => ({ body: box(0.6, 1, 10, 8.5, 3.5, dark) + box(0, 0, 9.5, 8, 3.5, main) + box(-1.5, -1.5, 4, 2.6, 1.3, light) }) },
  'peas': { tone: 'green', radius: 6.5, isUpright: true, draw: ([dark, main, light]) => ({ body: circle(0.8, 1.2, 6.5, dark) + circle(0, 0, 6.2, main) + circle(-2, -2, 1.9, light) }) },
  'olives': disc(([dark, main, light]) => ({ body: circle(0, 0, 9.5, main) + circle(0, 0, 3.6, dark) + circle(-4, -4, 2, light) }), 9.5, 'black'),
  'chili-rings': { tone: 'tomato', radius: 7, draw: ([dark, main]) => ({ body: `<circle r="6" fill="#FBE9AE" stroke="${main}" stroke-width="3"/>` + circle(2, 0, 1, dark) + circle(-2, 1, 1, dark) }) },
  'cabbage-strands': { tone: 'purple', radius: 7, reach: 12.5, draw: ([dark, main, light], random) => ({ body: line(`M-10 0q10 ${n(between(random, -13, 13))} 20 0`, oneOf(random, [dark, main, light, main]), 4) }) },
  'salad-leaves': { tone: 'lime', radius: 27, draw: ([dark, main, light], random) => ({ outline: lump(random, 26, 20, ''), body: lump(random, 27, 21, dark, 9, 7) + lump(random, 23, 17, main, 9, 7) + line('M-22 0H20M-8 0l8 -9M-8 0l8 9M4 0l7 -7M4 0l7 7', light, 1.8) }) },
  // Potatoes, pasta, grains, pulses
  'potatoes': { tone: 'butter', radius: 15, isUpright: true, draw: (_, random) => {
    const turn = between(random, 0, 180);
    return { outline: oval(0, 0, 17, 14, '', turn), body: oval(0, 0, 17, 14, '#D9A640', turn) + oval(-1, -1.5, 15, 12, '#F6D77E', turn) + oval(-5, -5, 5, 2.8, '#FFF0BE', -30) };
  } },
  'fried-potatoes': { tone: 'gold', radius: 13, draw: ([dark, main, light], random) => ({ outline: oval(0, 0, 14, 11, ''), body: oval(0, 0, 14, 11, dark, between(random, 0, 40)) + oval(-1, -1, 11.5, 8.5, light, between(random, 0, 60)) + circle(3, 2, 2, main, 'opacity=".7"') + circle(-4, 0, 1.4, main, 'opacity=".7"') }) },
  'fries': { tone: 'butter', radius: 14, reach: 24, draw: ([dark, main, light]) => ({ outline: box(0, 0, 46, 9, 2, ''), body: box(0, 0, 46, 9, 2, dark) + box(-0.6, -1, 44, 6.5, 2, main) + box(-2, -2, 32, 1.8, 0.9, light) }) },
  'dumplings': { tone: 'cream', radius: 28, isUpright: true, draw: ([dark, main, light]) => ({ outline: oval(0, 0, 29, 28, ''), body: oval(0, 0, 29, 28, dark) + oval(-2, -3, 25, 23, main) + oval(-9, -11, 8, 5, light, -30) }) },
  'gnocchi': { tone: 'cream', radius: 13, draw: ([dark, main, light]) => ({ outline: oval(0, 0, 15, 10, ''), body: oval(0, 0, 15, 10, dark) + oval(-0.8, -1, 13.5, 8.4, main) + line('M-7 -5q2 5 0 10M-1 -6q2 6 0 12M5 -5q2 5 0 10', dark, 1.5, 'opacity=".7"') + oval(-6, -4, 4, 1.6, light, -20) }) },
  'short-pasta': { tone: 'butter', radius: 17, reach: 23, draw: ([dark, main, light]) => ({ outline: box(0, 0, 38, 12, 5, ''), body: path('M-19 -6L15 -6L21 6L-13 6Z', dark, `stroke="${dark}" stroke-width="2" stroke-linejoin="round"`) + path('M-18 -5.500L14 -5.500L19 4.500L-13 4.500Z', main) + line('M-15 -3H13M-12 1.500H16', light, 1.5) + oval(17.5, 0, 2.2, 6, '#A9743A', -26) }) },
  'spiral-pasta': { tone: 'butter', radius: 17, reach: 21, draw: ([dark, main, light]) => ({ outline: box(0, 0, 40, 14, 7, ''), body: [-14, -7, 0, 7, 14].map((x) => oval(x, 0, 4.2, 9, dark, 28) + oval(x - 0.6, -0.6, 3, 7.5, main, 28) + oval(x - 1.4, -2.5, 1, 3, light, 28)).join('') }) },
  'ravioli': { tone: 'cream', radius: 20, reach: 25, draw: ([dark, main, light]) => ({ outline: box(0, 0, 38, 36, 4, ''), body: box(0, 0, 38, 36, 4, dark) + box(-0.5, -0.8, 35, 33, 4, main) + `<rect x="-14" y="-13" width="28" height="26" rx="9" fill="${light}" stroke="${dark}" stroke-width="1.4" stroke-dasharray="3 2.500"/>` }) },
  'rice-grains': { tone: 'white', radius: 5, reach: 6.5, draw: ([dark, main]) => ({ body: oval(0.5, 1, 6, 2.6, dark) + oval(0, 0, 5.8, 2.2, main) }) },
  'lentils': { tone: 'brown', radius: 6, reach: 7.5, draw: ([dark, main, light], random) => ({ body: oval(1, 1.8, 6.5, 5, '#2B1408', 0, 'opacity=".4"') + oval(0, 0, 6.5, 5, oneOf(random, [main, light, dark, light])) + oval(-1.5, -1.5, 2.4, 1.4, light, 0, 'opacity=".8"') }) },
  'beans': { tone: 'red', radius: 10, reach: 12.5, draw: ([dark, main, light]) => ({ outline: path('M-12 2C-13 -9 12 -11 12 1C12 9 5 9 3 5C1 2 -2 3 -4 6C-7 10 -11 8 -12 2Z', ''), body: path('M-12 2C-13 -9 12 -11 12 1C12 9 5 9 3 5C1 2 -2 3 -4 6C-7 10 -11 8 -12 2Z', dark) + path('M-11 1C-11 -8 11 -10 11 0C11 7 6 7 4 3.500C1 0 -3 1 -5 4C-7 8 -10 7 -11 1Z', main) + oval(-3, -4.5, 5, 1.6, light) }) },
  'chickpeas': { tone: 'butter', radius: 9, isUpright: true, draw: ([dark, main, light]) => ({ outline: circle(0, 0, 9, ''), body: circle(0, 0, 9, dark) + circle(-0.6, -0.6, 7.8, main) + circle(-2.8, -2.8, 2.4, light) + line('M2 5q3 -1 4 -4', dark, 1.4) }) },
  // Meat, fish, eggs, cheese
  'meat-chunks': { tone: 'brown', radius: 15, draw: ([dark, main, light], random) => ({ outline: lump(random, 13, 11, ''), body: lump(random, 14, 12, dark, 6, 7) + lump(random, 11, 8.5, main, 6, 6) + oval(-3, -4, 5, 2, light, -20, 'opacity=".7"') }) },
  'mince': { tone: 'brown', radius: 6, reach: 8, draw: ([dark, main, light], random) => ({ body: oval(0, 1.5, 7.5, 6, '#3A1608', 0, 'opacity=".5"') + oval(0, 0, 7, 5.5, oneOf(random, [main, dark, main])) + circle(-2, -2, 1.8, light) }) },
  'meatballs': { tone: 'brown', radius: 19, isUpright: true, draw: ([dark, main, light], random) => ({ outline: circle(0, 0, 19, ''), body: circle(0, 0, 19, dark) + circle(-1.5, -2, 16.5, main) + Array.from({ length: 7 }, () => circle(between(random, -11, 11), between(random, -11, 11), between(random, 1.2, 2.6), oneOf(random, [dark, light]), 'opacity=".6"')).join('') + oval(-6, -8, 5.5, 3, light, -30, 'opacity=".8"') }) },
  'meat-slices': { tone: 'pink', radius: 26, draw: ([dark, main, light]) => ({ outline: oval(0, 0, 30, 21, ''), body: oval(0, 0, 30, 21, '#8A4A1C') + oval(0, -0.5, 27, 18.5, dark) + oval(-1, -1, 23, 15, main) + line('M-14 -4Q0 -9 14 -3M-12 5Q2 1 13 6', light, 1.8) }) },
  'sausages': { tone: 'brown', radius: 42, reach: 51, draw: ([dark, main, light], random) => {
    const bend = between(random, 6, 16);
    return { outline: line(`M-38 0Q0 ${n(bend)} 38 0`, '', 25), body: line(`M-38 0Q0 ${n(bend)} 38 0`, dark, 25) + line(`M-38 -1.500Q0 ${n(bend - 1.5)} 38 -1.500`, main, 20) + line(`M-34 -7Q0 ${n(bend - 7)} 30 -7`, light, 3.5) + [-20, 0, 20].map((x) => line(`M${x - 4} ${n(bend * 0.35 + 6)}l8 -9`, dark, 2.4)).join('') };
  } },
  'sausage-slices': disc(([dark, main, light]) => ({ body: oval(0, 0, 17, 13, dark) + oval(0, 0, 14, 10, main) + circle(-3, -2, 1.8, light) + circle(4, 3, 1.6, light) + circle(3, -4, 1.3, light) }), 15, 'pink', oval(0, 0, 17, 13, '')),
  'ham-cubes': { tone: 'pink', radius: 7, draw: ([dark, main, light]) => ({ body: box(0.8, 1.2, 12, 11, 2, dark) + box(0, 0, 11.5, 10, 2, main) + box(-1, -2, 7, 2.4, 1, light) }) },
  'bacon': { tone: 'red', radius: 24, reach: 36, draw: ([dark, main]) => ({ outline: line('M-28 0q9 -11 19 0t19 0t18 0', '', 13), body: line('M-28 0q9 -11 19 0t19 0t18 0', dark, 14) + line('M-28 -1q9 -11 19 0t19 0t18 0', main, 10) + line('M-28 -2q9 -11 19 0t19 0t18 0', '#F9D5C8', 3.5) }) },
  'shrimps': { tone: 'pink', radius: 17, draw: ([dark, main, light]) => ({ outline: line('M-12 6A13 13 0 1 1 10 9', '', 11), body: line('M-12 6A13 13 0 1 1 10 9', dark, 12) + line('M-12 5A13 13 0 1 1 10 8', main, 8.5) + line('M-13 -3l5 1M-6 -11l3 5M5 -12l-1 5M13 -4l-5 2', light, 2.2) + path('M8 6l11 1l-7 10Z', dark) }) },
  'fried-eggs': { tone: 'yellow', radius: 38, isUpright: true, draw: ([dark, main, light], random) => ({ outline: circle(0, 0, 36, ''), body: lump(random, 37, 33, '#E9DCC2', 8, 12) + lump(random, 35, 31, '#FFFDF6', 8, 12) + circle(1, 2, 14.5, dark) + circle(0, 0, 14, main) + circle(-4, -4, 4.5, light) }) },
  'egg-halves': { tone: 'yellow', radius: 18, draw: ([dark, main, light]) => ({ outline: oval(0, 0, 21, 16, ''), body: oval(0, 0, 21, 16, '#E2D2B0') + oval(-0.6, -0.8, 19.5, 14.5, '#FFFDF6') + circle(2, 0, 9, dark) + circle(1.6, -0.5, 8.2, main) + circle(-1, -3, 2.4, light) }) },
  'cubes': { tone: 'white', radius: 14, draw: ([dark, main, light]) => ({ outline: box(0, 0, 24, 22, 3.5, ''), body: box(0, 0, 24, 22, 3.5, dark) + box(-0.6, -0.8, 22, 19.5, 3, main) + box(-1.5, -2, 15, 12.5, 2.5, light, 0, 'opacity=".75"') }) },
  'grated-cheese': { tone: 'cream', radius: 6, draw: ([, main, light], random) => ({ body: box(0, 0, 11, 2.8, 1.4, oneOf(random, [main, light])) }) },
  'melted-cheese': { tone: 'cream', radius: 24, draw: ([dark, main, light], random) => ({ body: lump(random, 23, 20, main, 7, 9) + oval(-1, -1, 12, 10, light) + circle(6, 5, 3, dark, 'opacity=".8"') + circle(-9, 7, 1.8, dark, 'opacity=".6"') }) },
  'butter-pats': { tone: 'butter', radius: 22, draw: ([dark, main, light]) => ({ outline: box(0, 0, 34, 30, 5, ''), body: box(1, 1.5, 34, 30, 5, dark) + box(0, 0, 34, 30, 5, main) + box(-2, -2, 27, 22, 4, light) }) },
  // Fruit and sweets
  'berries': { tone: 'blue', radius: 11, isUpright: true, draw: ([dark, main, light]) => ({ outline: circle(0, 0, 11, ''), body: circle(0, 0, 11, main) + circle(0, 0, 4, dark) + circle(-4, -4, 3, light) }) },
  'raspberries': { tone: 'red', radius: 12, isUpright: true, draw: ([dark, main, light]) => ({ outline: circle(0, 0, 12, ''), body: circle(0, 0, 12, main) + around(6, (a) => circle(7 * Math.cos(a), 7 * Math.sin(a), 4.2, light)) + circle(0, 0, 4, dark) }) },
  'strawberries': { tone: 'tomato', radius: 17, draw: ([dark, main, light]) => ({ outline: path('M0 19C-13 10 -18 -4 -11 -11C-6 -16 6 -16 11 -11C18 -4 13 10 0 19Z', ''), body: path('M0 19C-13 10 -18 -4 -11 -11C-6 -16 6 -16 11 -11C18 -4 13 10 0 19Z', dark) + path('M-1 17C-13 9 -16 -4 -10 -10C-5 -14 5 -14 10 -10C15 -4 11 9 -1 17Z', main) + [[-7, -3], [0, -5], [7, -3], [-4, 4], [4, 4], [0, 11]].map(([x, y]) => oval(x!, y!, 1, 1.7, '#FBE9AE')).join('') + oval(-7, -6, 2.6, 1.6, light, -40) + path('M-11 -11L-4 -17L0 -12L4 -17L11 -11L3 -8L0 -11L-3 -8Z', '#5E7A33') }) },
  'cherries': { tone: 'red', radius: 12, reach: 24, isUpright: true, draw: ([dark, main, light]) => ({ outline: circle(0, 0, 12, ''), body: circle(0, 0, 12, dark) + circle(-0.8, -0.8, 10.5, main) + oval(-4, -5, 3, 2, light, -35) + line('M1 -3Q6 -14 14 -18', '#5E7A33', 2) }) },
  'fruit-slices': { tone: 'cream', radius: 18, draw: ([dark, main, light]) => ({ outline: path('M-20 -4C-14 16 14 16 20 -4C10 5 -10 5 -20 -4Z', ''), body: path('M-21 -5C-15 17 15 17 21 -5C10 5 -10 5 -21 -5Z', dark) + path('M-18 -2C-12 13 12 13 18 -2C9 6 -9 6 -18 -2Z', main) + line('M-10 6Q0 9 10 6', light, 2) }) },
  'round-slices': disc(([dark, main, light]) => ({ body: circle(0, 0, 14, dark) + circle(-0.4, -0.6, 12.3, main) + circle(-0.6, -0.8, 6, light) + around(5, (a) => circle(3.4 * Math.cos(a), 3.4 * Math.sin(a), 0.9, dark, 'opacity=".7"')) }), 14, 'cream'),
  'lemon-slices': disc(([dark, main]) => ({ body: circle(0, 0, 22, dark) + circle(0, 0, 19, '#FFF6CF') + circle(0, 0, 16.5, main) + around(8, (a) => line(`M0 0L${n(16 * Math.cos(a))} ${n(16 * Math.sin(a))}`, '#FFF6CF', 2.2)) }), 22, 'yellow'),
  'raisins': { tone: 'chocolate', radius: 6, draw: ([dark, main, light]) => ({ body: oval(0.6, 1, 6.5, 4.6, dark) + oval(0, 0, 6, 4, main) + line('M-3 -1q3 -2 6 0', light, 1.2) }) },
  'nuts': { tone: 'toast', radius: 8, reach: 11, draw: ([dark, main, light]) => ({ outline: path('M-10 0C-7 -8 5 -7 11 0C5 7 -7 8 -10 0Z', ''), body: path('M-10 0C-7 -8 5 -7 11 0C5 7 -7 8 -10 0Z', dark) + path('M-9 -0.500C-6 -6.500 4 -6 9 -0.500C4 5 -6 6 -9 -0.500Z', main) + line('M-6 -1Q0 -3 6 -0.500M-5 2Q0 1 4 2', light, 1.2) }) },
  'chocolate-chips': { tone: 'chocolate', radius: 5, draw: ([dark, main, light]) => ({ body: circle(0.6, 1, 5, dark) + circle(0, 0, 4.4, main) + circle(-1.3, -1.4, 1.3, light) }) },
  'cream-dollops': { tone: 'white', radius: 21, isUpright: true, draw: ([dark, main, light]) => ({ outline: circle(0, 0, 21, ''), body: around(6, (a) => circle(12 * Math.cos(a), 12 * Math.sin(a), 9.5, dark)) + around(6, (a) => circle(11.5 * Math.cos(a) - 0.8, 11.5 * Math.sin(a) - 0.8, 8.4, main)) + circle(0, 0, 11, dark, 'opacity=".6"') + circle(-0.6, -0.8, 9.6, main) + line('M-5 1A5 5 0 1 1 2 5', light, 2.4) + circle(-1, -1, 2, light) }) },
  'scoops': { tone: 'cream', radius: 30, isUpright: true, draw: ([dark, main, light], random) => ({ outline: circle(0, 0, 30, ''), body: lump(random, 28, 28, dark, 11, 9) + circle(-1, -2, 26, main) + oval(-10, -12, 8, 5, light, -35) + line('M4 12q8 -1 12 -8', dark, 2.4, 'opacity=".6"') }) },
  'cookies': disc(([dark, main, light], random) => ({ body: circle(0, 0, 25, dark) + circle(-1, -1.5, 22.5, main) + oval(-7, -9, 9, 5, light, -30, 'opacity=".6"') + Array.from({ length: 6 }, () => circle(between(random, -14, 14), between(random, -14, 14), between(random, 1.6, 2.8), dark, 'opacity=".55"')).join('') }), 25, 'gold'),
  'star-cookies': { tone: 'gold', radius: 24, draw: ([dark, main, light]) => {
    const star = (r: number) => Array.from({ length: 10 }, (_, index) => `${n((index % 2 ? r * 0.55 : r) * Math.sin((index * Math.PI) / 5))},${n(-(index % 2 ? r * 0.55 : r) * Math.cos((index * Math.PI) / 5))}`).join(' ');
    const shape = (r: number, fill: string) => `<polygon points="${star(r)}" fill="${fill}" stroke="${fill}" stroke-width="6" stroke-linejoin="round"/>`;
    return { outline: shape(22, ''), body: shape(22, dark) + shape(18, main) + shape(10, light) };
  } },
  'muffins': { tone: 'gold', radius: 28, isUpright: true, draw: ([dark, main, light]) => ({ outline: circle(0, 0, 28, ''), body: around(14, (a) => circle(23 * Math.cos(a), 23 * Math.sin(a), 5, '#E9DCC2')) + circle(0, 0, 23, dark) + circle(-1, -1.5, 20.5, main) + oval(-6, -8, 9, 6, light, -30, 'opacity=".7"') }) },
  'bread-rolls': { tone: 'gold', radius: 33, draw: ([dark, main, light]) => ({ outline: oval(0, 0, 38, 28, ''), body: oval(0, 0, 38, 28, dark) + oval(-1, -2, 35, 25, main) + oval(-9, -10, 14, 7, light, -15, 'opacity=".7"') + line('M-22 2Q0 -8 22 2', light, 5) + line('M-22 4Q0 -5 22 4', dark, 1.8) }) },
  'bread-slices': { tone: 'toast', radius: 36, draw: ([dark, main, light], random) => ({ outline: path('M-34 -16C-40 -34 40 -34 34 -16V22Q34 29 27 29H-27Q-34 29 -34 22Z', ''), body: path('M-34 -16C-40 -34 40 -34 34 -16V22Q34 29 27 29H-27Q-34 29 -34 22Z', dark) + path('M-30 -15C-34 -29 34 -29 30 -15V20Q30 25 25 25H-25Q-30 25 -30 20Z', light) + Array.from({ length: 9 }, () => oval(between(random, -24, 24), between(random, -18, 19), between(random, 1.4, 3), between(random, 1, 2), main)).join('') }) },
  'croutons': { tone: 'gold', radius: 10, draw: ([dark, main, light]) => ({ outline: box(0, 0, 16, 15, 2.5, ''), body: box(0, 0, 16, 15, 2.5, dark) + box(-0.8, -1, 13.5, 12, 2, main) + box(-1.5, -2, 8, 6, 1.5, light) }) },
  // On top
  'leaves': { tone: 'green', radius: 14, reach: 23, draw: (tone) => ({ outline: path(leafShape, ''), body: leaf(tone) }) },
  'herb-sprigs': { tone: 'green', radius: 19, reach: 25, draw: (tone) => ({ body: line('M0 24Q1 6 0 -6', tone[0], 2) + [[0, -12, 0, 0.62], [-9, -3, -55, 0.58], [9, -3, 55, 0.58], [-8, 9, -65, 0.45], [8, 9, 65, 0.45]].map(([x, y, turn, scale]) => turned(x!, y!, turn!, scale!, leaf(tone))).join('') }) },
  'rosemary': { tone: 'green', radius: 24, reach: 34, draw: ([dark, main, light]) => ({ body: line('M0 28V-26', '#8A6A3A', 2) + [-20, -13, -6, 1, 8, 15].map((y) => line(`M0 ${y + 4}l-10 -7`, dark, 3) + line(`M0 ${y + 4}l10 -7`, main, 3)).join('') + line('M0 -26V-32', light, 3) }) },
  'chopped-herbs': { tone: 'green', radius: 5, draw: ([dark, main, light], random) => ({ body: box(0, 0, 8, 3.4, 1.7, oneOf(random, [dark, main, main, light])) }) },
  'seeds': { tone: 'cream', radius: 4, draw: ([dark, main]) => ({ body: oval(0.4, 0.8, 4.2, 2.4, dark) + oval(0, 0, 3.8, 2, main) }) },
  'pepper': { tone: 'chocolate', radius: 2.5, draw: ([dark, main], random) => ({ body: circle(0, 0, between(random, 1, 2), oneOf(random, [dark, main])) }) },
} satisfies Record<string, Piece>;

export type PieceName = keyof typeof PIECES;
