// The only place that calculates and rounds amounts. Used by server and client.

export const UNITS = ['g', 'kg', 'ml', 'l', 'Stück', 'Prise', 'Bund', 'Zehe', 'Scheibe', 'Dose', 'Packung', 'EL', 'TL'] as const;
export type Unit = (typeof UNITS)[number];

export const MAX_AMOUNT = 100_000;

export interface Amount {
  /** In the unit as entered. Empty means "etwas". */
  amount: number | null;
  unit: Unit;
}

const BASE: Partial<Record<Unit, Unit>> = { kg: 'g', l: 'ml' };
const LARGE: Partial<Record<Unit, Unit>> = { g: 'kg', ml: 'l' };
/** Nobody measures finer than a quarter of a spoon. They never turn into each other or into ml. */
const SPOONS: readonly Unit[] = ['EL', 'TL'];
const PLURALS: Partial<Record<Unit, string>> = {
  Prise: 'Prisen',
  Zehe: 'Zehen',
  Scheibe: 'Scheiben',
  Dose: 'Dosen',
  Packung: 'Packungen',
};

const round = (value: number, digits: number) => Number(value.toFixed(digits));

export const isUnit = (value: unknown): value is Unit => UNITS.includes(value as Unit);

/** Stored form: weights in g, volumes in ml. */
export function toBase({ amount, unit }: Amount): Amount {
  const base = BASE[unit];
  // Rounding removes what the multiplication adds: 1.005 * 1000 is 1004.9999999999999.
  return base ? { amount: amount === null ? null : round(amount * 1000, 3), unit: base } : { amount, unit };
}

/** The way back from the stored form to the unit as entered. */
export function fromBase(stored: Amount, enteredUnit: Unit): Amount {
  const amount = BASE[enteredUnit] && stored.amount !== null ? round(stored.amount / 1000, 6) : stored.amount;
  return { amount, unit: enteredUnit };
}

/** Small amounts such as yeast or spices need the digit, large ones have to be easy to weigh. */
function roundBase(value: number): number {
  if (value >= 20) return Math.round(value / 5) * 5;
  if (value >= 10) return Math.round(value);
  return Math.max(Math.round(value * 10) / 10, 0.1);
}

/**
 * Converts to other portions. The own portions of a recipe keep exactly what was
 * entered, everything else is rounded so that it can be weighed. `share` is for a step
 * that only needs a part of it.
 */
export function scale(entered: Amount, basePortions: number, portions: number, share = 1): Amount {
  if (entered.amount === null || (portions === basePortions && share === 1)) return entered;
  const base = toBase(entered);
  return roundScaled((base.amount! * share * portions) / basePortions, base.unit);
}

/** For a value in the stored form. */
function roundScaled(value: number, unit: Unit): Amount {
  if (SPOONS.includes(unit)) return { amount: Math.max(Math.round(value * 4) / 4, 0.25), unit };
  const large = LARGE[unit];
  // Pieces can be halved, so they keep two digits. Nothing ever becomes zero.
  if (!large) return { amount: Math.max(round(value, 2), 0.01), unit };
  const rounded = roundBase(value);
  return rounded >= 1000 ? { amount: rounded / 1000, unit: large } : { amount: rounded, unit };
}

/** Nobody buys half of it. */
const WHOLE: readonly Unit[] = ['Stück', 'Bund', 'Zehe', 'Scheibe', 'Dose', 'Packung'];

export interface Need {
  entered: Amount;
  basePortions: number;
  portions: number;
}

/**
 * Adds up what several recipes need of one ingredient: one amount for each unit, because
 * spoons never turn into g or ml. First the sum, then the rounding, otherwise three times
 * 0.4 packs would be three. What nobody gave an amount for only counts if it is alone.
 */
export function sum(needs: Need[]): Amount[] {
  const sums = new Map<Unit, { value: number; isAsEntered: boolean }>();
  for (const { entered, basePortions, portions } of needs) {
    if (entered.amount === null) continue;
    const { amount, unit } = toBase(entered);
    const { value, isAsEntered } = sums.get(unit) ?? { value: 0, isAsEntered: true };
    sums.set(unit, { value: value + (amount! * portions) / basePortions, isAsEntered: isAsEntered && portions === basePortions });
  }
  return UNITS.flatMap((unit) => {
    const found = sums.get(unit);
    return found ? [roundForShopping(found.value, unit, found.isAsEntered)] : [];
  });
}

function roundForShopping(value: number, unit: Unit, isAsEntered: boolean): Amount {
  // Adding thirds leaves 3.0000000000000004, that is no fourth egg.
  const exact = round(value, 6);
  if (WHOLE.includes(unit)) return { amount: Math.max(Math.ceil(round(exact, 3)), 1), unit };
  // The own portions show the same as the recipe, see "scale".
  if (!isAsEntered) return roundScaled(exact, unit);
  const large = LARGE[unit];
  const amount = round(exact, 3);
  return large && amount >= 1000 ? { amount: round(amount / 1000, 6), unit: large } : { amount, unit };
}

/** "200 g + 2 EL". Pieces only need their unit next to something else. */
export function formatAmounts(amounts: Amount[]): string {
  if (amounts.length === 0) return 'etwas';
  return amounts.map((amount) => (amounts.length > 1 && amount.unit === 'Stück' ? `${amountText(amount.amount)} Stück` : formatAmount(amount))).join(' + ');
}

/** As text with a German comma, the way it goes into an input field. */
export const amountText = (amount: number | null): string => (amount === null ? '' : String(amount).replace('.', ','));

export function formatAmount({ amount, unit }: Amount): string {
  if (amount === null) return 'etwas';
  // "4 Eier" as in the design, not "4 Stück Eier".
  if (unit === 'Stück') return amountText(amount);
  return `${amountText(amount)} ${(amount > 1 && PLURALS[unit]) || unit}`;
}

// Only fractions that are exact as a decimal number. A phone may replace "1/2" by "½".
const FRACTIONS: Record<string, number> = { '1/2': 0.5, '1/4': 0.25, '3/4': 0.75, '½': 0.5, '¼': 0.25, '¾': 0.75 };

/** "3/4", "1 1/2" or "1½". Without the space "11/2" could mean two things, so it is none. */
function parseFraction(input: string): number | undefined {
  const match = /^(?:(\d+)\s+)?(\d\/\d)$|^(\d+)?\s*([½¼¾])$/.exec(input.replace(/\s*[/\u2044]\s*/, '/'));
  const fraction = match && FRACTIONS[match[2] ?? match[4]!];
  return fraction ? Number(match[1] ?? match[3] ?? 0) + fraction : undefined;
}

/** Reads what someone typed. Throws with a message for that person. */
export function parseAmount(text: string): number | null {
  const input = text.trim();
  if (!input) return null;
  // "1.500" is 1500 to one person and 1.5 to the next. Being wrong here ruins the dish.
  if (/^[1-9]\d{0,2}\.\d{3}$/.test(input)) {
    throw new Error(`Bei „${input}“ ist unklar, was gemeint ist. Schreib ${input.replace('.', '')} oder ${amountText(Number(input))}.`);
  }
  const fraction = parseFraction(input);
  if (fraction !== undefined) return checkAmount(fraction);
  if (/[/\u2044]/.test(input)) {
    throw new Error(`„${input}“ geht nicht als Menge. Brüche gehen mit 1/2, 1/4 und 3/4, zum Beispiel 1 1/2.`);
  }
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(input)) throw new Error(`„${input}“ ist keine Zahl. Schreib zum Beispiel 250 oder 1,5.`);
  return checkAmount(Number(input.replace(',', '.')));
}

export function checkAmount(amount: number): number {
  if (!(amount > 0)) throw new Error('Eine Menge muss größer als 0 sein. Lass sie leer, wenn sie offen ist.');
  if (amount > MAX_AMOUNT) throw new Error(`Eine Menge ist zu groß. Höchstens ${MAX_AMOUNT} geht.`);
  if (round(amount, 3) !== amount) throw new Error('Eine Menge hat zu viele Nachkommastellen. Höchstens drei gehen.');
  return amount;
}
