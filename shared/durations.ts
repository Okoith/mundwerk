/** A time that a text mentions, for display and later for the timers of the cooking mode. */
export interface Duration {
  /** As written: "10 bis 15 Minuten" */
  text: string;
  seconds: number;
  /** The upper end of "10 bis 15 Minuten", otherwise the same. */
  maxSeconds: number;
}

const WORDS: Record<string, number> = {
  eine: 1, einer: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, zwölf: 12,
  fünfzehn: 15, zwanzig: 20, dreißig: 30, vierzig: 40, 'eine halbe': 0.5, 'einer halben': 0.5, eineinhalb: 1.5, anderthalb: 1.5, zweieinhalb: 2.5,
};
const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '1/2': 0.5, '1/4': 0.25, '3/4': 0.75 };

// Longer words first, "eine" would otherwise be found in "eine halbe".
const WORD = Object.keys(WORDS)
  .sort((a, b) => b.length - a.length)
  .join('|')
  .replaceAll(' ', '\\s+');
const NUMBER = `(?:\\d+\\s*[½¼¾]|\\d+\\s+[13]/[24]|[13]/[24]|[½¼¾]|\\d+(?:[.,]\\d{1,2})?|${WORD})`;
const UNIT = '(?:Minuten?|Stunden?|Sekunden?|h|(?:Min|Std|Sek)\\.?)(?![\\p{L}\\d-])';
// Neither in the middle of a number nor of a word.
const PATTERN = new RegExp(
  `(?<![\\p{L}\\d.,/-])(${NUMBER})(?:\\s*(${UNIT}))?(?:\\s*(?:bis(?:\\s+zu)?|–|-|oder)\\s*(${NUMBER}))?\\s*(${UNIT})`,
  'giu',
);
// "alle 5 Minuten umrühren" says how often, not how long.
const INTERVAL = /(?:^|[^\p{L}])(?:alle|jede|aller)\s+(?:ca\.?\s+|etwa\s+)?$/iu;
const MAX_SECONDS = 7 * 24 * 60 * 60;

function readNumber(text: string): number {
  const clean = text.toLowerCase().replace(/\s+/g, ' ');
  if (clean in WORDS) return WORDS[clean]!;
  const mixed = /^(\d+)?\s*([½¼¾]|[13]\/[24])$/.exec(clean);
  if (mixed) return Number(mixed[1] ?? 0) + FRACTIONS[mixed[2]!]!;
  return Number(clean.replace(',', '.'));
}

const unitSeconds = (unit: string) => (/^m/i.test(unit) ? 60 : /^(st|h)/i.test(unit) ? 3600 : 1);

/** Finds the times in a text. Leaves out what could mean something else. */
export function findDurations(text: string): Duration[] {
  const found: (Duration & { start: number; end: number; unit: number; isRange: boolean })[] = [];
  for (const match of text.matchAll(PATTERN)) {
    const [whole, from, ownUnit, to, lastUnit] = match as unknown as [string, string, string | undefined, string | undefined, string];
    const start = match.index;
    if (INTERVAL.test(text.slice(0, start))) continue;
    const unit = unitSeconds(lastUnit);
    const seconds = Math.round(readNumber(from) * (ownUnit ? unitSeconds(ownUnit) : unit));
    const maxSeconds = to ? Math.round(readNumber(to) * unit) : seconds;
    if (!(seconds > 0) || maxSeconds < seconds || maxSeconds > MAX_SECONDS) continue;
    const entry = { text: whole.replace(/\s+/g, ' ').trim(), seconds, maxSeconds, start, end: start + whole.length, unit, isRange: Boolean(to) };

    // "1 Stunde 30 Minuten" is one time.
    const last = found.at(-1);
    const between = last && text.slice(last.end, start);
    if (last && last.unit === 3600 && !last.isRange && unit === 60 && !entry.isRange && seconds < 3600 && /^\s*(und\s+)?$/i.test(between!)) {
      Object.assign(last, {
        text: text.slice(last.start, entry.end).replace(/\s+/g, ' ').trim(),
        seconds: last.seconds + seconds,
        maxSeconds: last.seconds + seconds,
        end: entry.end,
        unit,
      });
    } else found.push(entry);
  }
  const unique = new Map(found.map(({ text, seconds, maxSeconds }) => [`${seconds} ${maxSeconds}`, { text, seconds, maxSeconds }]));
  return [...unique.values()];
}
