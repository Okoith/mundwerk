// The large parts of a picture: what a dish mainly is, and what covers all of it.
// Shapes from design/illustrationen/probelauf/bausteine.py.
import { type Drawn, PIECES, type Random, between, box, circle, line, n, oneOf, oval, path } from './picture-pieces.ts';
import { TONES, type Tone, type ToneName } from './picture-tones.ts';

/** Where food may lie. */
export interface Area {
  x: number;
  y: number;
  rx: number;
  ry: number;
  isRound: boolean;
}

const SHADE = '#2B2018';
const TAU = 2 * Math.PI;
const rotated = (x: number, y: number, turn: number, body: string, scale = 1) => `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(turn)})${scale === 1 ? '' : ` scale(${Number(scale.toFixed(3))})`}">${body}</g>`;

/** Random places at least `gap` apart. When it gets full they move closer, but none is left out. */
export function scatter(random: Random, count: number, { x, y, rx, ry, isRound }: Area, gap: number): [number, number][] {
  const places: [number, number][] = [];
  let distance = gap;
  for (let misses = 0; places.length < count; ) {
    const angle = random() * TAU;
    const far = Math.sqrt(random());
    const [px, py] = isRound ? [x + rx * far * Math.cos(angle), y + ry * far * Math.sin(angle)] : [x + between(random, -rx, rx), y + between(random, -ry, ry)];
    if (places.every(([ox, oy]) => (px - ox) ** 2 + (py - oy) ** 2 >= distance ** 2)) {
      places.push([px, py]);
      misses = 0;
    } else if ((misses += 1) > 60) {
      distance *= 0.92;
      misses = 0;
    }
  }
  return places;
}

/** A closed soft outline that follows the area. */
function pool(random: Random, { x, y, rx, ry }: Area, wobble = 0.08): string {
  const points = Array.from({ length: 10 }, (_, index) => {
    const angle = (index * TAU) / 10;
    const far = 1 - random() * wobble * 2;
    return [x + rx * far * Math.cos(angle), y + ry * far * Math.sin(angle)] as const;
  });
  const middle = (a: readonly [number, number], b: readonly [number, number]) => `${n((a[0] + b[0]) / 2)} ${n((a[1] + b[1]) / 2)}`;
  return `M${middle(points.at(-1)!, points[0]!)}${points.map((point, index) => `Q${n(point[0])} ${n(point[1])} ${middle(point, points[(index + 1) % points.length]!)}`).join('')}Z`;
}

interface Cover {
  tone: ToneName;
  draw(area: Area, tone: Tone, random: Random): string;
}

const inset = (area: Area, share: number): Area => ({ ...area, rx: area.rx * share, ry: area.ry * share });
/** How much larger the area is than the one of a plate. */
const sizeOf = ({ rx, ry }: Area) => (rx * ry) / 115 ** 2;

export const COVERS = {
  /** A sauce or a cream that has run. */
  sauce: {
    tone: 'tomato',
    draw(area, [dark, main, light], random) {
      const shape = pool(random, area);
      return `<g transform="translate(2 4)" opacity=".2">${path(shape, SHADE)}</g>${path(shape, dark)}${rotated(area.x - 1, area.y - 2, 0, `<g transform="translate(${n(-area.x)} ${n(-area.y)})">${path(shape, main)}</g>`, 0.94)}${line(`M${n(area.x - area.rx * 0.6)} ${n(area.y - area.ry * 0.3)}Q${n(area.x - area.rx * 0.3)} ${n(area.y - area.ry * 0.75)} ${n(area.x + area.rx * 0.25)} ${n(area.y - area.ry * 0.65)}`, light, 5, 'opacity=".7"')}`;
    },
  },
  /** Browned crust of a lasagne or a gratin. */
  gratin: {
    tone: 'butter',
    draw(area, [dark, main, light], random) {
      const all = area.isRound ? oval(area.x, area.y, area.rx * 1.07, area.ry * 1.07, main) : box(area.x, area.y, area.rx * 2.32, area.ry * 2.36, 12, main);
      const spots = scatter(random, Math.round(34 * sizeOf(area)), inset(area, 0.94), 26)
        .map(([x, y]) => oval(x, y, between(random, 12, 23), between(random, 9, 15), oneOf(random, [light, light, '#F6D98A', dark, '#C5661F']), between(random, 0, 180), 'opacity=".8"'))
        .join('');
      const crumbs = scatter(random, Math.round(30 * sizeOf(area)), area, 18)
        .map(([x, y]) => circle(x, y, between(random, 2.5, 5.5), oneOf(random, ['#A9501A', '#B9532A', '#8A3E0C']), 'opacity=".7"'))
        .join('');
      return all + spots + crumbs;
    },
  },
  /** Spaghetti, tagliatelle and other long pasta. */
  noodles: {
    tone: 'butter',
    draw(area, [dark, main, light], random) {
      return Array.from({ length: Math.round(28 + 47 * sizeOf(area)) }, () => {
        const far = Math.sqrt(between(random, 0.03, 0.8));
        const start = between(random, 0, TAU);
        const turn = between(random, 1.2, 3);
        // Some lie across, otherwise there is a hole in the middle.
        const lift = random() < 0.25 ? 0.1 : 1.25;
        const at = (angle: number, more = 1) => `${n(area.x + area.rx * far * more * Math.cos(angle))} ${n(area.y + area.ry * far * more * Math.sin(angle))}`;
        const d = `M${at(start)}Q${at(start + turn / 2, lift)} ${at(start + turn)}`;
        return line(d, dark, 8.5) + line(d, oneOf(random, [main, light, main]), 5.5);
      }).join('');
    },
  },
  /** Rice, couscous, bulgur, quinoa. */
  grains: {
    tone: 'white',
    draw(area, [dark, main, light], random) {
      const shape = pool(random, area, 0.05);
      return `<g transform="translate(2 5)" opacity=".2">${path(shape, SHADE)}</g>${path(shape, dark)}${path(shape, main, 'opacity=".55"')}${scatter(random, Math.round(330 * sizeOf(area)), inset(area, 0.94), 6)
        .map(([x, y]) => {
          const turn = between(random, 0, 180);
          return oval(x + 0.6, y + 1.2, 5.6, 2.3, dark, turn) + oval(x, y, 5.4, 2.1, oneOf(random, [main, main, light]), turn);
        })
        .join('')}`;
    },
  },
  /** Mashed potatoes, polenta, porridge, quark. */
  mash: {
    tone: 'cream',
    draw(area, [dark, main, light], random) {
      const shape = pool(random, area, 0.06);
      const swirl = [0.72, 0.46, 0.2]
        .map((far) => line(`M${n(area.x - area.rx * far)} ${n(area.y + area.ry * far * 0.2)}Q${n(area.x - area.rx * far * 0.6)} ${n(area.y - area.ry * far * 1.2)} ${n(area.x + area.rx * far * 0.4)} ${n(area.y - area.ry * far * 0.8)}T${n(area.x + area.rx * far * 0.8)} ${n(area.y + area.ry * far * 0.6)}`, dark, 4, 'opacity=".8"'))
        .join('');
      return `<g transform="translate(3 5)" opacity=".22">${path(shape, SHADE)}</g>${path(shape, main)}${swirl}${oval(area.x - area.rx * 0.45, area.y - area.ry * 0.5, area.rx * 0.18, area.ry * 0.09, light, -35)}`;
    },
  },
  /** Cream or yoghurt stirred into a soup. */
  swirl: {
    tone: 'cream',
    draw({ x, y, rx, ry }, [, main]) {
      const at = (a: number, b: number) => `${n(x + rx * a)} ${n(y + ry * b)}`;
      return (
        line(`M${at(-0.62, 0.1)}C${at(-0.6, -0.62)} ${at(0.5, -0.74)} ${at(0.62, -0.05)}C${at(0.66, 0.5)} ${at(-0.1, 0.7)} ${at(-0.28, 0.28)}C${at(-0.36, -0.1)} ${at(0.12, -0.3)} ${at(0.24, 0)}`, main, 8, 'opacity=".9"') +
        line(`M${at(-0.8, -0.1)}Q${at(-0.74, -0.5)} ${at(-0.44, -0.72)}`, main, 4, 'opacity=".55"')
      );
    },
  },
  /** Fine lines of chocolate, icing or sauce. */
  drizzle: {
    tone: 'chocolate',
    draw({ x, y, rx, ry }, [, main], random) {
      const rows = 7;
      const d = Array.from({ length: rows }, (_, row) => {
        const height = -0.72 + (row * 1.44) / (rows - 1);
        const width = Math.sqrt(1 - height ** 2) * 0.95 * (row % 2 ? -1 : 1);
        return `${row ? 'L' : 'M'}${n(x - rx * width)} ${n(y + ry * height)}L${n(x + rx * width)} ${n(y + ry * (height + between(random, 0.02, 0.1)))}`;
      }).join('');
      return line(d, main, 4.5, 'opacity=".9"');
    },
  },
  /** Crumble on a cake, fried onions, toasted breadcrumbs. */
  crumble: {
    tone: 'gold',
    draw(area, tone, random) {
      return scatter(random, Math.round(95 * sizeOf(area)), area, 13)
        .map(([x, y]) => oval(x + 1, y + 2, 8, 6.5, tone[0]) + oval(x, y, 7.6, 6, oneOf(random, [tone[1], tone[2], tone[1]]), between(random, 0, 90)) + circle(x - 2, y - 2, 1.8, tone[2]))
        .join('');
    },
  },
  /** Icing sugar, cinnamon, cocoa, parmesan. */
  dusting: {
    tone: 'white',
    draw(area, [, main, light], random) {
      return scatter(random, Math.round(170 * sizeOf(area)), area, 6)
        .map(([x, y]) => circle(x, y, between(random, 0.7, 2.1), oneOf(random, [main, light]), 'opacity=".85"'))
        .join('');
    },
  },
  /** Where a lasagne or a tray bake is cut into portions. */
  cuts: {
    tone: 'brown',
    draw({ x, y, rx, ry, isRound }, [, , light]) {
      const at = (a: number, b: number) => `${n(x + rx * a)} ${n(y + ry * b)}`;
      const d = isRound
        ? [0.4, 1.18, 1.97, 2.75].map((angle) => `M${at(-Math.cos(angle), -Math.sin(angle))}L${at(Math.cos(angle), Math.sin(angle))}`)
        : [`M${at(0, -1.14)}V${n(y + ry * 1.14)}`, `M${at(-1.12, -0.38)}H${n(x + rx * 1.12)}`, `M${at(-1.12, 0.38)}H${n(x + rx * 1.12)}`];
      return line(d.join(''), light, 3.5, 'opacity=".8"');
    },
  },
} satisfies Record<string, Cover>;

export type CoverName = keyof typeof COVERS;

export interface Main {
  tone: ToneName;
  /** Is drawn with lines where it is cut. */
  isCut?: true;
  /** Around 0/0, reaches about 100 far. */
  draw(tone: Tone, random: Random): Drawn;
}

const disc: Area = { x: 0, y: 0, rx: 100, ry: 100, isRound: true };
const pieSlice = (radius: number, from: number, to: number, fill: string) => {
  const at = (degrees: number) => `${n(radius * Math.cos((degrees * Math.PI) / 180))} ${n(radius * Math.sin((degrees * Math.PI) / 180))}`;
  return path(`M0 0L${at(from)}A${radius} ${radius} 0 ${to - from > 180 ? 1 : 0} 1 ${at(to)}Z`, fill);
};
const CUTLET = 'M-86 2C-78 -46 -14 -64 26 -46C70 -54 104 -14 84 22C76 58 24 66 -8 56C-54 66 -102 46 -86 2Z';
const FILLET = 'M-96 6C-84 -34 -10 -52 48 -38C84 -30 104 -8 96 8C84 34 20 44 -34 38C-72 34 -100 26 -96 6Z';

export const MAINS = {
  /** Schnitzel, cordon bleu, breaded fish or cheese. */
  cutlets: {
    tone: 'gold',
    draw([dark, main, light], random) {
      const crumbs = scatter(random, 60, { x: 0, y: 4, rx: 74, ry: 46, isRound: true }, 10)
        .map(([x, y]) => oval(x, y, between(random, 3, 7), between(random, 2, 4), oneOf(random, [dark, light, '#EDB65C']), between(random, 0, 180), 'opacity=".7"'))
        .join('');
      return { outline: path(CUTLET, ''), body: path(CUTLET, dark) + `<g transform="scale(.93)">${path(CUTLET, main)}</g>` + crumbs };
    },
  },
  /** Steak, roast, chop, meat loaf from above. */
  steaks: {
    tone: 'brown',
    draw([dark, main, light]) {
      const stripes = [-46, -18, 10, 38].map((x) => line(`M${x} -30l22 62`, dark, 7, 'opacity=".75"')).join('');
      return { outline: path(CUTLET, ''), body: path(CUTLET, dark) + `<g transform="translate(-1 -3) scale(.92)">${path(CUTLET, main)}</g>${stripes}` + line('M-66 -4Q-50 -38 -10 -42', light, 5, 'opacity=".7"') };
    },
  },
  /** Rolled meat with two threads. */
  roulades: {
    tone: 'brown',
    draw([dark, main, light]) {
      return {
        outline: box(0, 0, 190, 100, 44, ''),
        body: box(0, 0, 190, 100, 44, dark) + box(-2, -7, 170, 72, 33, main) + line('M-62 -24Q0 -36 58 -24', light, 7, 'opacity=".6"') + [-42, 32].map((x) => box(x, 0, 8, 100, 4, '#EAD9B4')).join('') + line('M66 -26Q84 0 66 26M76 -10Q82 0 76 12', dark, 5),
      };
    },
  },
  /** Salmon and other fillets. */
  'fish-fillets': {
    tone: 'pink',
    draw([dark, main, light]) {
      const grain = [-62, -34, -6, 22, 50].map((x) => line(`M${x} -26q16 26 -2 54`, light, 5)).join('');
      return { outline: path(FILLET, ''), body: path(FILLET, dark) + `<g transform="translate(-1 -3) scale(.93)">${path(FILLET, main)}</g>${grain}` };
    },
  },
  'whole-fish': {
    tone: 'blue',
    draw([dark, main, light]) {
      const shape = 'M-100 0C-70 -42 10 -44 58 -10L96 -34C90 -10 90 10 96 34L58 10C10 44 -70 42 -100 0Z';
      const scales = [-28, 0, 28].map((x) => line(`M${x} -20q12 9 0 18q12 9 0 18`, light, 3.5)).join('');
      return { outline: path(shape, ''), body: path(shape, dark) + `<g transform="translate(-1 -3) scale(.92)">${path(shape, main)}</g>${scales}` + line('M-58 -24Q-44 0 -58 24', dark, 4) + circle(-76, -7, 6, '#FFF8EA') + circle(-76, -7, 3, SHADE) };
    },
  },
  'chicken-legs': {
    tone: 'gold',
    draw([dark, main, light], random) {
      const shape = 'M-92 -4C-94 -52 -30 -66 6 -40C28 -22 48 -14 66 -12L68 12C44 16 26 26 4 42C-30 64 -90 46 -92 -4Z';
      const spots = scatter(random, 22, { x: -36, y: 0, rx: 46, ry: 36, isRound: true }, 13).map(([x, y]) => circle(x, y, between(random, 1.5, 4), dark, 'opacity=".45"')).join('');
      return { outline: path(shape, ''), body: box(80, 0, 34, 14, 7, '#F6E6B8') + circle(95, -7, 8, '#FFF8E0') + circle(95, 7, 8, '#F6E6B8') + path(shape, dark) + `<g transform="translate(-3 -3) scale(.92)">${path(shape, main)}</g>${spots}` + oval(-46, -24, 22, 9, light, -18, 'opacity=".8"') };
    },
  },
  /** A stack of pancakes or crêpes, lying on top of each other. */
  pancakes: {
    tone: 'gold',
    draw([dark, main, light]) {
      const stack = ([[12, 14], [-6, 9], [5, 2], [-2, -6]] as const).map(([x, y]) => oval(x + 2, y + 5, 88, 84, SHADE, 0, 'opacity=".16"') + oval(x, y, 88, 84, light) + oval(x - 1, y - 2, 84, 80, dark) + oval(x - 2, y - 4, 76, 72, main));
      return { outline: oval(6, 8, 90, 88, ''), body: stack.join('') };
    },
  },
  /** A whole round cake or tart with one piece pulled out. */
  cakes: {
    isCut: true,
    tone: 'butter',
    draw([, main, light]) {
      const part = (from: number, to: number) => pieSlice(100, from, to, '#B9701F') + pieSlice(92, from, to, main) + pieSlice(80, from, to, light) + pieSlice(56, from, to, main) + pieSlice(54, from, to, light);
      const cuts = [95, 140, 185, 230, 275, 320].map((degrees) => line(`M0 0L${n(98 * Math.cos((degrees * Math.PI) / 180))} ${n(98 * Math.sin((degrees * Math.PI) / 180))}`, '#B9701F', 2, 'opacity=".55"')).join('');
      return { outline: pieSlice(100, 50, 360, '') + `<g transform="translate(22 10)">${pieSlice(96, 2, 48, '')}</g>`, body: part(50, 360) + cuts + `<g transform="translate(22 10)">${part(2, 48)}</g>` };
    },
  },
  /** Pieces of a cake, a pie or a quiche. */
  'cake-slices': {
    tone: 'butter',
    draw([dark, main, light]) {
      const shape = 'M-96 0L70 -58Q92 0 70 58Z';
      return { outline: path(shape, '', 'stroke-linejoin="round"'), body: path(shape, dark, `stroke="${dark}" stroke-width="8" stroke-linejoin="round"`) + path('M-84 -1L58 -50Q74 0 58 46Z', main) + path('M-66 -2L38 -38Q50 0 38 32Z', light) + line('M74 -52Q92 0 74 52', '#B9701F', 9) };
    },
  },
  /** Bread, sponge cake or meat loaf from a tin. */
  loaves: {
    tone: 'gold',
    draw([dark, main, light], random) {
      const spots = scatter(random, 16, { x: 0, y: 0, rx: 78, ry: 34, isRound: false }, 16).map(([x, y]) => circle(x, y, between(random, 1.5, 3.4), dark, 'opacity=".4"')).join('');
      return { outline: box(0, 0, 200, 108, 40, ''), body: box(0, 0, 200, 108, 40, dark) + box(-2, -4, 186, 92, 34, main) + spots + path('M-74 -4Q0 -26 74 -4Q0 16 -74 -4Z', light) + line('M-74 -4Q0 -26 74 -4', dark, 3) };
    },
  },
  /** Pizza, tarte flambée. Without topping, only dough and sauce. */
  pizzas: {
    isCut: true,
    tone: 'tomato',
    draw([dark, main], random) {
      const edge = Array.from({ length: 16 }, (_, index) => oval(91 * Math.cos(index * 0.39), 91 * Math.sin(index * 0.39), between(random, 4, 9), between(random, 2, 5), oneOf(random, ['#A9601F', '#C27A26', '#8A4A1C']), index * 22, 'opacity=".65"')).join('');
      const cuts = [0.4, 1.18, 1.97, 2.75].map((angle) => line(`M${n(-99 * Math.cos(angle))} ${n(-99 * Math.sin(angle))}L${n(99 * Math.cos(angle))} ${n(99 * Math.sin(angle))}`, '#7A2B12', 2, 'opacity=".5"')).join('');
      return { outline: circle(0, 0, 100, ''), body: circle(0, 0, 100, '#C98A3A') + circle(-1.5, -1.5, 97, '#E5B565') + edge + circle(0, 0, 83, dark) + circle(-0.8, -0.8, 79, main) + cuts };
    },
  },
  /** Flatbread, tortilla, naan, wraps lying open. */
  flatbreads: {
    tone: 'toast',
    draw([dark, main, light], random) {
      const spots = scatter(random, 24, inset(disc, 0.84), 22).map(([x, y]) => oval(x, y, between(random, 4, 11), between(random, 3, 7), oneOf(random, [dark, main, '#8A5A2B']), between(random, 0, 180), 'opacity=".5"')).join('');
      const shape = pool(random, { ...disc, ry: 92 }, 0.04);
      return { outline: path(shape, ''), body: path(shape, dark) + `<g transform="scale(.96)">${path(shape, light)}</g>${spots}` };
    },
  },
  /** Omelette or crêpe, folded in half. */
  omelettes: {
    tone: 'yellow',
    draw([dark, main, light], random) {
      const shape = 'M-98 22C-96 -48 -40 -72 4 -72C52 -72 98 -46 98 22C70 44 -66 46 -98 22Z';
      const spots = scatter(random, 14, { x: 0, y: -14, rx: 74, ry: 40, isRound: true }, 18).map(([x, y]) => oval(x, y, between(random, 5, 13), between(random, 3, 6), '#C98A3A', between(random, 0, 180), 'opacity=".45"')).join('');
      return { outline: path(shape, ''), body: path(shape, dark) + `<g transform="translate(0 -4) scale(.95)">${path(shape, main)}</g>${spots}` + line('M-84 20C-40 38 40 38 84 20', light, 7) };
    },
  },
  waffles: {
    tone: 'gold',
    draw([dark, main, light]) {
      const petals = Array.from({ length: 5 }, (_, index) => [48 * Math.sin((index * TAU) / 5), -48 * Math.cos((index * TAU) / 5)] as const);
      const holes = [-60, -36, -12, 12, 36, 60].flatMap((x) => [-60, -36, -12, 12, 36, 60].filter((y) => x ** 2 + y ** 2 < 6000).map((y) => box(x, y, 16, 16, 3, dark) + box(x + 1.5, y + 1.5, 12, 12, 2, main))).join('');
      return { outline: petals.map(([x, y]) => circle(x, y, 48, '')).join(''), body: petals.map(([x, y]) => circle(x, y, 48, dark)).join('') + petals.map(([x, y]) => circle(x * 0.98, y * 0.98, 44, light)).join('') + holes };
    },
  },
  /** Filled and rolled: wraps, burritos, strudel, spring rolls, filled crêpes. */
  rolls: {
    tone: 'toast',
    draw([dark, main, light], random) {
      const spots = scatter(random, 12, { x: -10, y: 0, rx: 70, ry: 20, isRound: false }, 16).map(([x, y]) => oval(x, y, between(random, 4, 9), between(random, 2, 4), dark, between(random, 0, 60), 'opacity=".5"')).join('');
      return { outline: box(0, 0, 200, 66, 30, ''), body: box(0, 0, 200, 66, 30, dark) + box(-2, -4, 188, 52, 25, main) + spots + line('M-80 -18Q0 -26 60 -18', light, 6, 'opacity=".8"') + oval(88, 0, 11, 29, light) + oval(88, 0, 7, 22, '#B9532A') + circle(88, -8, 4, '#8FA65A') + circle(89, 8, 4, '#F2BE3A') };
    },
  },
  skewers: {
    tone: 'brown',
    draw(tone) {
      const parts = [-60, -30, 0, 30, 60].map((x, index) => {
        const [dark, main, light] = index % 2 ? TONES[index === 1 ? 'tomato' : 'yellow'] : tone;
        return box(x, 0, 27, 34, 7, dark) + box(x - 0.8, -2, 23, 28, 6, main) + box(x - 3, -10, 13, 5, 2.5, light, 0, 'opacity=".7"');
      });
      return { outline: box(0, 0, 150, 34, 8, ''), body: line('M-100 0H100', '#C9A06A', 5) + parts.join('') };
    },
  },
  /** Burgers and filled rolls, the salad looks out at the edge. */
  burgers: {
    tone: 'gold',
    draw([dark, main, light], random) {
      const seeds = scatter(random, 22, { x: -4, y: -8, rx: 56, ry: 50, isRound: true }, 15).map(([x, y]) => oval(x, y, 4.4, 2.6, '#FFF8E0', between(random, 0, 180))).join('');
      const salad = Array.from({ length: 13 }, (_, index) => circle(84 * Math.cos(index * 0.483), 84 * Math.sin(index * 0.483), 15, index % 2 ? '#7D9A45' : '#A9BB62')).join('');
      return { outline: circle(0, 0, 96, ''), body: salad + circle(6, 8, 82, '#C5381C') + circle(0, 0, 82, dark) + circle(-2, -3, 76, main) + oval(-26, -34, 28, 16, light, -30, 'opacity=".7"') + seeds };
    },
  },
  /** Halves of peppers, courgettes or aubergines with a filling. */
  'stuffed-vegetables': {
    tone: 'tomato',
    draw([dark, main, light], random) {
      const shape = 'M-94 0C-90 -48 -30 -58 24 -48C64 -44 84 -22 88 -6L104 -10V10L88 8C82 28 62 46 24 50C-30 58 -92 46 -94 0Z';
      const filling = scatter(random, 48, { x: -8, y: 0, rx: 66, ry: 32, isRound: true }, 10).map(([x, y]) => rotated(x, y, between(random, 0, 180), PIECES.mince.draw(TONES.brown, random).body)).join('');
      const cheese = scatter(random, 16, { x: -8, y: 0, rx: 58, ry: 26, isRound: true }, 14).map(([x, y]) => box(x, y, 15, 3.6, 1.8, '#F6E6B8', between(random, 0, 180))).join('');
      return { outline: path(shape, ''), body: path(shape, dark) + `<g transform="translate(-1 -2) scale(.95)">${path(shape, main)}</g>` + line('M-76 -20Q-50 -42 0 -42', light, 5) + oval(-8, 0, 76, 40, '#5A2C14') + filling + cheese };
    },
  },
} satisfies Record<string, Main>;

export type MainName = keyof typeof MAINS;

