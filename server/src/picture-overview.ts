// A sheet with several pictures and their names. For the trial by hand, see probe-pictures.ts.
import { fileURLToPath } from 'node:url';
import * as fontkit from 'fontkit';
import sharp, { type OverlayOptions } from 'sharp';

/** The image has no fonts installed, so letters are drawn as shapes from a font of our own. */
const font = fontkit.openSync(fileURLToPath(import.meta.resolve('@fontsource/nunito/files/nunito-latin-700-normal.woff2'))) as fontkit.Font;

const [WIDTH, HEIGHT, LABEL, GAP] = [480, 360, 40, 16];

function label(text: string, x: number, baseline: number, maxWidth: number): string {
  const { glyphs, positions, advanceWidth } = font.layout(text);
  const scale = Math.min(22 / font.unitsPerEm, maxWidth / advanceWidth);
  let pen = 0;
  const shapes = glyphs.map((glyph, index) => {
    const shape = `<path transform="translate(${pen})" d="${glyph.path.toSVG()}"/>`;
    pen += positions[index]!.xAdvance;
    return shape;
  });
  return `<g fill="#3B2A1E" transform="translate(${x} ${baseline}) scale(${scale} ${-scale})">${shapes.join('')}</g>`;
}

/** `picture` is a file, or nothing if it did not work out. */
export async function drawOverview(entries: { name: string; picture: string | null }[], columns: number, target: string): Promise<void> {
  const rows = Math.ceil(entries.length / columns);
  const [width, height] = [columns * (WIDTH + GAP) + GAP, rows * (HEIGHT + LABEL + GAP) + GAP];
  const place = (index: number) => ({ left: GAP + (index % columns) * (WIDTH + GAP), top: GAP + Math.floor(index / columns) * (HEIGHT + LABEL + GAP) });
  const labels = entries.map(({ name, picture }, index) => {
    const { left, top } = place(index);
    const empty = picture ? '' : `<rect x="${left}" y="${top}" width="${WIDTH}" height="${HEIGHT}" fill="#E9DCC2"/>${label('kein Bild', left + 190, top + 186, 100)}`;
    return empty + label(name, left + 2, top + HEIGHT + 27, WIDTH - 4);
  });
  const layers: OverlayOptions[] = [{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${labels.join('')}</svg>`), left: 0, top: 0 }];
  for (const [index, { picture }] of entries.entries()) if (picture) layers.push({ input: await sharp(picture).resize(WIDTH, HEIGHT).png().toBuffer(), ...place(index) });
  await sharp({ create: { width, height, channels: 3, background: '#FFF8EA' } }).composite(layers).png().toFile(target);
}
