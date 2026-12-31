import { finished, transact } from '../database.ts';
import { photoUrl } from '../photos.ts';

// The photos of the recipe that is being cooked, so that no step needs a network.
const PHOTOS = { name: 'mundwerk-kochen', stores: ['fotos'] };
const AT_ONCE = 3;

const read = (id: string) => transact(PHOTOS, 'readonly', (store) => finished(store!.get(id))) as Promise<ArrayBuffer | undefined>;

async function load(id: string): Promise<Blob> {
  const kept = await read(id).catch(() => undefined);
  if (kept) return new Blob([kept], { type: 'image/webp' });
  const response = await fetch(photoUrl(id));
  if (!response.ok) throw new Error(`Photo answered with ${response.status}`);
  const bytes = await response.arrayBuffer();
  // Without space on the phone it lasts until the app is closed.
  await transact(PHOTOS, 'readwrite', (store) => finished(store!.put(bytes, id))).catch(() => {});
  return new Blob([bytes], { type: 'image/webp' });
}

/** Loads the first ones first. Calls back for each, and returns whether all of them are there. */
export async function loadPhotos(ids: string[], onLoaded: (id: string, photo: Blob) => void): Promise<boolean> {
  const waiting = [...new Set(ids)];
  let isComplete = true;
  const work = async () => {
    for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
      try {
        onLoaded(id, await load(id));
      } catch {
        isComplete = false;
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return isComplete;
}

/** Removes all photos except those that are still needed. */
export async function forgetCookingPhotos(needed: string[] = []): Promise<void> {
  try {
    await transact(PHOTOS, 'readwrite', async (store) => {
      const keys = await finished(store!.getAllKeys());
      for (const key of keys) if (!needed.includes(String(key))) store!.delete(key);
    });
  } catch {
    // Nothing was kept either.
  }
}
