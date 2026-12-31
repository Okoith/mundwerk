import { DRAFT_DAYS } from '../../shared/draft.ts';
import { finished, transact } from './database.ts';

// Photos of a page that the server has not confirmed yet. One recipe at a time per account.
// A database of its own, so that nothing about the others has to change.
const PAGES = { name: 'mundwerk-seiten', stores: ['rezepte', 'fotos'] };

export interface PagePhoto {
  id: string;
  photo: Blob;
}

/** What someone has photographed so far. */
export interface PageSet {
  /** Becomes the id of the draft and later of the recipe, so that sending twice does no harm. */
  id: string;
  startedAt: number;
  photos: PagePhoto[];
}

interface StoredSet extends Omit<PageSet, 'photos'> {
  photos: { id: string; type: string }[];
}

/** Replaces what was there. Returns false if the phone does not keep it. */
export async function keepPages(userId: string, { id, startedAt, photos }: PageSet): Promise<boolean> {
  try {
    const known = await transact(PAGES, 'readonly', (_, files) => finished(files!.getAllKeys()));
    // Outside of the transaction, which would end while waiting. Plain bytes, because
    // Safari has lost files in its database before.
    const added = await Promise.all(photos.filter((photo) => !known.includes(photo.id)).map(async (photo) => ({ id: photo.id, bytes: await photo.photo.arrayBuffer() })));
    await transact(PAGES, 'readwrite', async (sets, files) => {
      const before = (await finished(sets!.get(userId))) as StoredSet | undefined;
      for (const photo of before?.photos ?? []) if (!photos.some((other) => other.id === photo.id)) files!.delete(photo.id);
      for (const { id: photoId, bytes } of added) files!.put(bytes, photoId);
      if (photos.length === 0) await finished(sets!.delete(userId));
      else await finished(sets!.put({ id, startedAt, photos: photos.map((photo) => ({ id: photo.id, type: photo.photo.type })) } satisfies StoredSet, userId));
    });
    return true;
  } catch {
    return false;
  }
}

export const forgetPages = (userId: string) => keepPages(userId, { id: '', startedAt: 0, photos: [] });

/** How many are waiting and since when, without reading them. */
export async function findPageInfo(userId: string): Promise<{ startedAt: number; count: number } | undefined> {
  try {
    const set = (await transact(PAGES, 'readonly', (sets) => finished(sets!.get(userId)))) as StoredSet | undefined;
    if (!set) return undefined;
    if (set.startedAt >= Date.now() - DRAFT_DAYS * 24 * 60 * 60 * 1000) return { startedAt: set.startedAt, count: set.photos.length };
    await forgetPages(userId);
  } catch {
    // Then there is nothing.
  }
  return undefined;
}

export async function findPages(userId: string): Promise<PageSet | undefined> {
  if (!(await findPageInfo(userId))) return undefined;
  try {
    return await transact(PAGES, 'readonly', async (sets, files) => {
      const set = (await finished(sets!.get(userId))) as StoredSet;
      const bytes = (await Promise.all(set.photos.map(({ id }) => finished(files!.get(id))))) as (ArrayBuffer | undefined)[];
      return { ...set, photos: set.photos.flatMap(({ id, type }, index) => (bytes[index] ? [{ id, photo: new Blob([bytes[index]], { type }) }] : [])) };
    });
  } catch {
    return undefined;
  }
}
