import fs from 'node:fs';
import type { Request } from 'express';
import { HttpError } from './errors.ts';

interface ReceiveOptions {
  maxSize: number;
  tooLarge: string;
  empty: string;
}

/** Writes the body to disk, so that waiting files take no memory. False if it was cut off. */
export async function receive(req: Request, file: string, { maxSize, tooLarge, empty }: ReceiveOptions): Promise<boolean> {
  let size = 0;
  const handle = await fs.promises.open(file, 'wx');
  try {
    // Reads on after the limit, otherwise the answer would not arrive. Not forever though.
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size <= maxSize) await handle.writeFile(chunk);
      else if (size > 2 * maxSize) break;
    }
    // The phone deletes its copy after the answer, so the file must not only be in memory.
    await handle.sync();
  } catch (error) {
    if (!req.complete) return false;
    throw error;
  } finally {
    await handle.close();
  }
  if (size > maxSize) throw new HttpError(413, tooLarge);
  if (size === 0) throw new HttpError(400, empty);
  return true;
}

/** The first bytes. They say what a file is, its name can say anything. */
export function readHead(file: string): string {
  const head = Buffer.alloc(12);
  const descriptor = fs.openSync(file, 'r');
  try {
    fs.readSync(descriptor, head, 0, head.length, 0);
  } finally {
    fs.closeSync(descriptor);
  }
  return head.toString('latin1');
}
