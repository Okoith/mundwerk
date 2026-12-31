// Called by images.ts with the uploaded file and the files to write: a large and a small
// one for recipes, or a single one that is meant to be read.
import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { readableSize } from './photo-limits.ts';

const FULL_SIZE = 1600;
const SMALL_SIZE = 800;

// Progressive files and other formats have to be unpacked completely, which takes up to
// 240 MB at this size. A plain JPEG is read in a reduced size and stays far below that.
const MAX_PIXELS = 50_000_000;
const MAX_PIXELS_PLAIN_JPEG = 220_000_000;

// The memory limit of the container matters more than speed, see SPEC.md.
sharp.cache(false);
sharp.concurrency(1);
// Whatever else the library can read is never needed and only a risk.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: ['VipsForeignLoadJpeg', 'VipsForeignLoadPng', 'VipsForeignLoadWebp'] });

const [source, full, small] = process.argv.slice(2) as [string, string, string?];
const options = { limitInputPixels: MAX_PIXELS_PLAIN_JPEG, failOn: 'error' } as const;
const inside = { fit: 'inside', withoutEnlargement: true } as const;

let picture: Buffer;
try {
  const { format, isProgressive, width, height, autoOrient } = await sharp(source, options).metadata();
  if (width * height > MAX_PIXELS && (format !== 'jpeg' || isProgressive)) throw new Error('Too many pixels');
  // Without "keepMetadata" the output has none.
  const upright = sharp(source, options).autoOrient();
  if (small) picture = await upright.resize(FULL_SIZE, FULL_SIZE, inside).webp({ quality: 80 }).toBuffer();
  else {
    const size = readableSize(autoOrient.width, autoOrient.height);
    // Small print suffers from strong compression.
    picture = await upright.resize(size.width, size.height, inside).webp({ quality: 90 }).toBuffer();
  }
} catch {
  // "UNREADABLE" in images.ts
  process.exit(3);
}
await writeFile(full, picture);
if (small) await sharp(picture).resize(SMALL_SIZE, SMALL_SIZE, inside).webp({ quality: 75 }).toFile(small);
