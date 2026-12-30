// Called by images.ts with the uploaded file and the two files to write.
import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';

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

const [source, full, small] = process.argv.slice(2) as [string, string, string];
const options = { limitInputPixels: MAX_PIXELS_PLAIN_JPEG, failOn: 'error' } as const;
const inside = { fit: 'inside', withoutEnlargement: true } as const;

let picture: Buffer;
try {
  const { format, isProgressive, width, height } = await sharp(source, options).metadata();
  if (width * height > MAX_PIXELS && (format !== 'jpeg' || isProgressive)) throw new Error('Too many pixels');
  // Without "keepMetadata" the output has none.
  picture = await sharp(source, options).autoOrient().resize(FULL_SIZE, FULL_SIZE, inside).webp({ quality: 80 }).toBuffer();
} catch {
  // "UNREADABLE" in images.ts
  process.exit(3);
}
await writeFile(full, picture);
await sharp(picture).resize(SMALL_SIZE, SMALL_SIZE, inside).webp({ quality: 75 }).toFile(small);
