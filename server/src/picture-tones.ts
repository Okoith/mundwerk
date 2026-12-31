// The colours of the pictures. Taken from design/illustrationen/probelauf/bausteine.py.

/** Dark edge, the colour itself, and where the light falls. */
export type Tone = readonly [dark: string, main: string, light: string];

export const TONES = {
  white: ['#DCCBAA', '#FFF8EA', '#FFFFFF'],
  cream: ['#D9BE8C', '#F6E6B8', '#FFF8E0'],
  butter: ['#D9A82E', '#F3D37C', '#FBE9AE'],
  yellow: ['#C9921A', '#F2BE3A', '#FBDD7E'],
  gold: ['#B9701F', '#DD9A3A', '#F5CB7E'],
  toast: ['#A9743A', '#C9985A', '#E9CB94'],
  orange: ['#C5661F', '#E77F2B', '#F7AE62'],
  tomato: ['#8E2310', '#C5381C', '#E8623A'],
  red: ['#8C1C33', '#B72C45', '#DB5068'],
  pink: ['#D9805A', '#F0A98C', '#F9D5C8'],
  brown: ['#5A2C14', '#8A4A1C', '#B9753A'],
  chocolate: ['#2F180C', '#54301C', '#7F5236'],
  green: ['#3F5522', '#5E7A33', '#8FA65A'],
  lime: ['#7D9A45', '#A9BB62', '#D3E3A6'],
  purple: ['#571A3F', '#8C3468', '#B565A0'],
  blue: ['#2C3458', '#46527E', '#8995BD'],
  black: ['#23121F', '#4A2B45', '#9A7694'],
} satisfies Record<string, Tone>;

export type ToneName = keyof typeof TONES;
export const TONE_NAMES = Object.keys(TONES) as ToneName[];

/** Base and pattern. Muted enough that the food stays in front. */
export const GROUNDS = {
  green: { cloth: ['#97A567', '#A9B67C'], wood: ['#6A7341', '#59622F'] },
  red: { cloth: ['#B9532A', '#C96A40'], wood: ['#9C4A2B', '#823A20'] },
  beige: { cloth: ['#C9B98F', '#D6C8A2'], wood: ['#C49A62', '#AD8350'] },
  yellow: { cloth: ['#DDA43A', '#E6B75C'], wood: ['#DDA43A', '#C88F2A'] },
  brown: { cloth: ['#8B6242', '#9C7452'], wood: ['#8B5A33', '#74482A'] },
  blue: { cloth: ['#6E8587', '#82989A'], wood: ['#5F7A78', '#4F6866'] },
} as const;

export type GroundTone = keyof typeof GROUNDS;
export const GROUND_TONES = Object.keys(GROUNDS) as GroundTone[];

/** Rim and edge of plates, bowls and pots. */
export const DISHES = {
  cream: ['#FFF8EA', '#DCCBAA'],
  green: ['#A9BB62', '#8A9C48'],
  blue: ['#5F7A78', '#47605E'],
  red: ['#C96A40', '#A8481C'],
  yellow: ['#E9B650', '#C88F2A'],
  dark: ['#565D5B', '#3A3F3E'],
} as const;

export type DishTone = keyof typeof DISHES;
export const DISH_TONES = Object.keys(DISHES) as DishTone[];
