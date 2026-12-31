// Called by painter.ts with the drawing and the two files to write.
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';

// See convert-photo.ts. Only drawings from picture-scene.ts get here.
sharp.cache(false);
sharp.concurrency(1);
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: ['VipsForeignLoadSvg'] });

const [source, full, small] = process.argv.slice(2) as [string, string, string];
const drawing = await readFile(source);
/** 400 × 300 at 72 dots per inch, so this makes it 1600 wide, as large as a photo. */
const picture = sharp(drawing, { density: 288 }).flatten({ background: '#ffffff' });
await picture.clone().webp({ quality: 82 }).toFile(full);
await picture.clone().resize(800).webp({ quality: 80 }).toFile(small);
