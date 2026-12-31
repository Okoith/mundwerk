// Draws a recipe as in design/pdf/muster-rezept.pdf. All measures are points and come from
// there. Only runs in the process of render-pdf.ts.
import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';

export interface PdfRecipe {
  title: string;
  author: string;
  description: string;
  /** "4 Portionen", "35 Minuten" */
  facts: string[];
  /** JPEG, already cut to 4:3. */
  picture: Buffer | null;
  ingredients: { amount: string; name: string }[];
  steps: { text: string; picture: Buffer | null }[];
}

type Document = InstanceType<typeof PDFDocument>;

interface Style {
  /** What the first one has no letter for comes from the next one. */
  fonts: string[];
  size: number;
  lineHeight: number;
  color: string;
}

// The tokens of design/README.md.
const OLIVE = '#4F5A2E';
const PUMPKIN = '#E0832F';
const CREAM = '#FFFBF3';
const BROWN = '#3B2F25';
const QUIET = '#6B5B49';
const LINE = '#E9DCC2';

const PAGE = { width: 595.28, height: 841.89 };
const LEFT = 48;
const RIGHT = PAGE.width - 48;
const TOP = 48;
const BOTTOM = 788;
const FOOTER = 811.2;
/** Where the steps begin next to the ingredients. */
const STEPS = 235;
const INGREDIENTS = { right: 206.6, row: 26.36, line: 14.6 };
const COVER = { x: 321.1, y: 54.7, width: 226.2, height: 169.3, radius: 13 };
const PHOTO = { width: 124, height: 93, radius: 7.5 };
const HEADING = 31.6;
const STEP_GAP = 17.9;
/** Enough of a step that is longer than a page to begin it on this one. */
const WORTH_BEGINNING = 150;

// As TTF, because the library cannot make WOFF2 smaller for the file.
const TEXT = ['nunito/400Regular/Nunito_400Regular.ttf'];
const BOLD = ['nunito/800ExtraBold/Nunito_800ExtraBold.ttf'];
const SERIF = ['young-serif/400Regular/YoungSerif_400Regular.ttf', ...BOLD];

const TITLE: Style = { fonts: SERIF, size: 27, lineHeight: 30, color: OLIVE };
const SECTION: Style = { fonts: SERIF, size: 16, lineHeight: 22, color: OLIVE };
const BODY: Style = { fonts: TEXT, size: 11.5, lineHeight: 16.7, color: BROWN };
const STRONG: Style = { ...BODY, fonts: BOLD };
const ROW: Style = { fonts: TEXT, size: 11, lineHeight: INGREDIENTS.line, color: BROWN };
const AMOUNT: Style = { ...ROW, fonts: BOLD };
const SMALL: Style = { fonts: TEXT, size: 9, lineHeight: 12, color: QUIET };

const require = createRequire(import.meta.url);

/** Words, with the spaces after them. Also after a hyphen and a slash within a word. */
const PIECES = /(?<=\s)(?=\S)|(?<=[\p{L}\d][-–/])(?=\p{L})/u;

export async function drawRecipe(recipe: PdfRecipe, write: (document: Document) => Promise<void>): Promise<void> {
  const document = new PDFDocument({
    size: [PAGE.width, PAGE.height],
    margin: 0,
    // The footers need to know how many pages there are.
    bufferPages: true,
    lang: 'de-DE',
    displayTitle: true,
    info: { Title: recipe.title, Creator: 'Mundwerk', Producer: 'Mundwerk' },
  });
  const written = write(document);
  new Drawing(document).draw(recipe);
  document.end();
  await written;
}

class Drawing {
  readonly #document: Document;
  readonly #letters = new Map<string, (code: number) => boolean>();
  #pages = 1;

  constructor(document: Document) {
    this.#document = document;
  }

  draw(recipe: PdfRecipe): void {
    const { ingredients, steps } = recipe;
    const { page, y } = this.#header(recipe);
    const lastPage = ingredients.length > 0 ? this.#ingredients(ingredients, page, y, steps.length > 0 ? INGREDIENTS.right : RIGHT) : -1;
    if (steps.length > 0) this.#steps(steps, page, y, lastPage);
    this.#footers(recipe.title);
  }

  /** Returns where the rest begins. */
  #header({ title, author, description, facts, picture }: PdfRecipe): { page: number; y: number } {
    this.#logo();
    if (picture) this.#picture(picture, COVER);
    const pictureEnd = picture ? COVER.y + COVER.height : 0;
    // Long texts go on below the picture in the whole width.
    const width = (y: number) => (y < pictureEnd + 6 ? COVER.x - 27 : RIGHT) - LEFT;
    let page = 0;
    let y = 76;
    const flow = (text: string, style: Style) => {
      for (let rest = this.#clean(text); rest; ) {
        if (y + style.lineHeight > BOTTOM) [page, y] = [page + 1, TOP];
        const [line, more] = this.#line(rest, style, page === 0 ? width(y) : RIGHT - LEFT);
        this.#go(page);
        this.#write(line, LEFT, y, style);
        y += style.lineHeight;
        rest = more;
      }
    };
    flow(title, this.#fitted(title, TITLE, width(y), 0.6, title.length > 70 ? 0.8 : 1));
    y += 12.8;
    flow(`Von ${author}`, { ...BODY, color: QUIET });
    y += 8.1;
    if (description) {
      flow(description, BODY);
      y += 11;
    }
    let x = LEFT;
    this.#go(page);
    for (const [index, fact] of facts.entries()) {
      if (index > 0) {
        this.#write('·', x + 5.25, y, { ...STRONG, color: PUMPKIN });
        x += 13.5;
      }
      this.#write(fact, x, y, STRONG);
      x += this.#width(fact, STRONG);
    }
    return { page, y: page > 0 ? y + 40.7 : Math.max(y + 40.7, pictureEnd ? pictureEnd + 35.3 : 0) };
  }

  /** Smaller if a word would have to be cut otherwise, but only as long as it is easy to read. */
  #fitted(text: string, style: Style, width: number, smallest: number, largest = 1): Style {
    const longest = Math.max(...this.#clean(text).split(PIECES).map((word) => this.#width(word.trimEnd(), style)));
    const share = Math.max(Math.min(largest, (width - 0.5) / longest), smallest);
    return { ...style, size: style.size * share, lineHeight: style.lineHeight * share };
  }

  /** Returns the last page they are on. */
  #ingredients(list: PdfRecipe['ingredients'], page: number, y: number, right: number): number {
    // "2,25 Packungen" goes on two lines, otherwise too little would be left for the names.
    const widths = list.flatMap(({ amount }) => {
      const whole = this.#width(amount, AMOUNT);
      return whole <= 60 ? whole : amount.split(' ').map((word) => this.#width(word, AMOUNT));
    });
    const nameLeft = LEFT + Math.min(Math.max(Math.max(...widths) + 11.9, 48.2), 88);
    for (const [index, { amount, name }] of list.entries()) {
      const amounts = this.#lines(amount, AMOUNT, nameLeft - 6 - LEFT);
      const nameStyle = this.#fitted(name, ROW, right - nameLeft, 0.78);
      const names = this.#lines(name, nameStyle, right - nameLeft);
      const height = Math.max(amounts.length, names.length, 1) * INGREDIENTS.line + (INGREDIENTS.row - INGREDIENTS.line);
      // A heading never stands alone at the end of a page.
      if (y + (index === 0 ? HEADING : 0) + height > BOTTOM) [page, y] = [page + 1, TOP];
      if (index === 0) {
        this.#go(page);
        this.#write('Zutaten', LEFT, y, SECTION);
        y += HEADING;
      }
      this.#go(page);
      amounts.forEach((line, index) => this.#write(line, LEFT, y + 6.2 + index * INGREDIENTS.line, AMOUNT));
      names.forEach((line, index) => this.#write(line, nameLeft, y + 6.2 + index * INGREDIENTS.line, nameStyle));
      y += height;
      this.#document.lineWidth(0.75).strokeColor(LINE).moveTo(LEFT, y).lineTo(right, y).stroke();
    }
    return page;
  }

  #steps(steps: PdfRecipe['steps'], page: number, y: number, lastPageOfIngredients: number): void {
    // Without the ingredients next to them they have the whole width.
    const left = (which: number) => (which <= lastPageOfIngredients ? STEPS : LEFT);
    for (const [index, step] of steps.entries()) {
      // The heading goes wherever the first step goes.
      const heading = index === 0 ? HEADING : 0;
      let plan = this.#layOut(step, left(page), y + heading);
      if (y + heading + plan.height > BOTTOM) {
        const next = this.#layOut(step, left(page + 1), TOP + heading);
        const isTooLong = TOP + heading + next.height > BOTTOM;
        if (!isTooLong || BOTTOM - y - heading < WORTH_BEGINNING) {
          [page, y] = [page + 1, TOP];
          plan = next;
        }
      }
      this.#go(page);
      if (heading) {
        this.#write('So geht’s', left(page), y, SECTION);
        y += heading;
      }
      this.#number(index + 1, left(page), y);
      if (step.picture) this.#picture(step.picture, { x: RIGHT - PHOTO.width, y, ...PHOTO });
      for (;;) {
        const fitting = plan.lines.filter(({ y: top }) => top + BODY.lineHeight <= BOTTOM + 1);
        for (const line of fitting) this.#write(line.text, left(page) + 34.1, line.y, BODY);
        if (fitting.length === plan.lines.length) break;
        // Only a step that is longer than a page gets here.
        const { rest } = plan.lines[fitting.length]!;
        [page, y] = [page + 1, TOP];
        this.#go(page);
        plan = this.#layOut({ text: rest, picture: null }, left(page), y);
      }
      y += plan.height + STEP_GAP;
    }
  }

  /** "rest" is the text from that line on. */
  #layOut({ text, picture }: PdfRecipe['steps'][number], left: number, y: number) {
    const lines: { text: string; y: number; rest: string }[] = [];
    const pictureEnd = picture ? y + PHOTO.height : 0;
    let lineTop = y + 1.2;
    for (let rest = this.#clean(text); rest; ) {
      const right = lineTop < pictureEnd + 6 ? RIGHT - PHOTO.width - 14 : RIGHT;
      const [line, more] = this.#line(rest, BODY, right - left - 34.1);
      lines.push({ text: line, y: lineTop, rest });
      lineTop += BODY.lineHeight;
      rest = more;
    }
    return { lines, height: Math.max(lineTop, pictureEnd, y + 23) - y };
  }

  #number(number: number, left: number, y: number): void {
    const [x, middle] = [left + 11.3, y + 11.5];
    this.#document.lineWidth(0.9).strokeColor(PUMPKIN).circle(x, middle, 11).stroke();
    const style: Style = { ...SECTION, size: 11, color: BROWN };
    this.#write(String(number), x - this.#width(String(number), style) / 2, middle - 7.9, style);
  }

  #footers(title: string): void {
    for (let page = 0; page < this.#pages; page += 1) {
      const count = `Seite ${page + 1} von ${this.#pages}`;
      const width = this.#width(count, SMALL);
      this.#go(page);
      this.#write(count, RIGHT - width, FOOTER, SMALL);
      const [line, more] = this.#line(this.#clean(title), SMALL, RIGHT - LEFT - width - 30);
      this.#write(more ? `${line} …` : line, LEFT, FOOTER, SMALL);
    }
  }

  /** The one from client/src/components/icons.tsx. */
  #logo(): void {
    this.#document
      .save()
      .translate(46.5, 46.8)
      .scale(0.5)
      .path('M3 13C3 6.5 8 2.5 15 2.500S27 6.5 27 13 22 23.5 15 23.500c-1.3 0-2.5-.1-3.7-.4L5 27l1.2-6.200C4.2 19 3 16.3 3 13Z')
      .fill(PUMPKIN)
      .path('M8.5 12.500h13c0 4-2.7 6.5-6.5 6.500s-6.5-2.5-6.5-6.500Z')
      .fill(CREAM)
      .restore();
    this.#write('Mundwerk', 65.25, 44.9, { ...SECTION, size: 13 });
  }

  #picture(picture: Buffer, { x, y, width, height, radius }: typeof COVER): void {
    this.#document.save().roundedRect(x, y, width, height, radius).clip().image(picture, x, y, { width, height }).restore();
  }

  #go(page: number): void {
    while (this.#pages <= page) {
      this.#document.addPage();
      this.#pages += 1;
    }
    this.#document.switchToPage(page);
  }

  /** Emojis are in none of the fonts. They go, anything else unknown stays visible. */
  #clean(text: string): string {
    return text
      .normalize('NFC')
      .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}](?<![\p{L}\p{N}©®™])|[\u00AD\u200B-\u200F\u2060\uFE00-\uFE0F\u{E0000}-\u{E007F}]/gu, '')
      .replace(/[^\S\n\u00A0\u202F]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .trim();
  }

  #lines(text: string, style: Style, width: number): string[] {
    const lines: string[] = [];
    for (let rest = this.#clean(text); rest; ) {
      const [line, more] = this.#line(rest, style, width);
      lines.push(line);
      rest = more;
    }
    return lines;
  }

  /** The next line, and what is left. */
  #line(text: string, style: Style, width: number): [line: string, rest: string] {
    const end = text.indexOf('\n');
    const paragraph = end < 0 ? text : text.slice(0, end);
    const after = end < 0 ? '' : text.slice(end);
    let line = '';
    let used = 0;
    // A line is never longer than this, and the whole text would take long every time.
    for (const piece of paragraph.slice(0, 400).split(PIECES)) {
      if (used + this.#width(piece.trimEnd(), style) > width) break;
      line += piece;
      used += this.#width(piece, style);
    }
    if (!line && paragraph) {
      // One word that is too long for any line.
      for (const letter of paragraph) {
        const letterWidth = this.#width(letter, style);
        if (line && used + letterWidth > width) break;
        line += letter;
        used += letterWidth;
      }
    }
    const rest = paragraph.slice(line.length).trimStart();
    return [line.trimEnd(), rest ? rest + after : after.slice(1)];
  }

  #width(text: string, { fonts, size }: Style): number {
    let width = 0;
    for (const { font, part } of this.#runs(text, fonts)) width += this.#document.font(font).fontSize(size).widthOfString(part);
    return width;
  }

  /** "y" is the upper edge of the line in the sense of the font. */
  #write(text: string, x: number, y: number, { fonts, size, color }: Style): void {
    this.#document.fillColor(color).fontSize(size);
    // All parts on one line, although the fonts have different heights.
    const baseline = y + (fonts === SERIF ? 1.046 : 0.955) * size;
    for (const { font, part } of this.#runs(text, fonts)) {
      this.#document.font(font).text(part, x, baseline, { baseline: 'alphabetic', lineBreak: false });
      x += this.#document.widthOfString(part);
    }
  }

  #runs(text: string, fonts: string[]): { font: string; part: string }[] {
    const runs: { font: string; part: string }[] = [];
    for (const letter of text) {
      const found = fonts.find((font) => this.#has(font, letter.codePointAt(0)!));
      // A space or an accent stays with what is before it.
      const font = found ?? this.#load(fonts[0]!);
      const last = runs.at(-1);
      const part = found ? letter : '?';
      if (last && (last.font === font || (letter === ' ' && this.#has(last.font, 32)))) last.part += part;
      else runs.push({ font, part });
    }
    return runs;
  }

  #has(name: string, code: number): boolean {
    this.#load(name);
    return this.#letters.get(name)!(code);
  }

  #load(name: string): string {
    if (!this.#letters.has(name)) {
      this.#document.registerFont(name, require.resolve(`@expo-google-fonts/${name}`));
      const { font } = (this.#document.font(name) as unknown as { _font: { font: { hasGlyphForCodePoint(code: number): boolean } } })._font;
      this.#letters.set(name, (code) => font.hasGlyphForCodePoint(code));
    }
    return name;
  }
}
