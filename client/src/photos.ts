import { MAX_PHOTO_SIZE } from '../../shared/recipe.ts';
import { upload } from './api.ts';

/** Address of a saved photo. The small version is for lists. */
export const photoUrl = (id: string, small = false) => `/media/${id}${small ? '-klein' : ''}.webp`;

// Photos that are not uploaded yet. Text drafts live in localStorage, which only takes text.
const DATABASE = 'mundwerk';
const STORE = 'fotos';
const KEEP = 30 * 24 * 60 * 60 * 1000;

interface StoredPhoto {
  photo: Blob;
  savedAt: number;
}

const finished = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function withStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const opening = indexedDB.open(DATABASE, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
  const database = await finished(opening);
  try {
    const transaction = database.transaction(STORE, mode);
    const done = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    // Only a completed transaction survives closing the app.
    const [result] = await Promise.all([finished(action(transaction.objectStore(STORE))), done]);
    return result;
  } finally {
    database.close();
  }
}

/** Returns false if the phone does not keep it. */
export async function keepPhoto(key: string, photo: Blob): Promise<boolean> {
  try {
    await withStore('readwrite', (store) => store.put({ photo, savedAt: Date.now() } satisfies StoredPhoto, key));
    return true;
  } catch {
    return false;
  }
}

export async function findPhoto(key: string): Promise<Blob | undefined> {
  try {
    return ((await withStore('readonly', (store) => store.get(key))) as StoredPhoto | undefined)?.photo;
  } catch {
    return undefined;
  }
}

export async function forgetPhotos(keys: Iterable<string>): Promise<void> {
  for (const key of keys) await withStore('readwrite', (store) => store.delete(key)).catch(() => {});
}

/** Removes what a draft has left behind that nobody came back to. */
export async function forgetOldPhotos(): Promise<void> {
  try {
    const keys = await withStore('readonly', (store) => store.getAllKeys());
    const photos = (await withStore('readonly', (store) => store.getAll())) as StoredPhoto[];
    await forgetPhotos(keys.filter((_, index) => (photos[index]?.savedAt ?? 0) < Date.now() - KEEP).map(String));
  } catch {
    // Then there is nothing to remove.
  }
}

/** Longest edge after shrinking on the phone. The server goes further down. */
const SHRUNK_WIDTH = 2400;

/**
 * Most photos go up as they are. What the server would refuse is made smaller here, as
 * far as this browser can read it: photos over 15 MB, and HEIC on the iPhone.
 */
async function prepare(photo: Blob): Promise<Blob> {
  const head = new TextDecoder('latin1').decode(await photo.slice(4, 8).arrayBuffer());
  if (photo.size <= MAX_PHOTO_SIZE && head !== 'ftyp') return photo;
  try {
    // Reading it in a reduced size keeps 48 megapixels from filling the memory.
    const image = await createImageBitmap(photo, { resizeWidth: SHRUNK_WIDTH, resizeQuality: 'high' });
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    image.close();
    const smaller = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (smaller) return smaller;
  } catch {
    // Not readable here. The server knows how to explain it.
  }
  if (photo.size > MAX_PHOTO_SIZE) throw new Error('Das Foto ist zu groß. Höchstens 15 MB gehen.');
  return photo;
}

/** Returns the id under which the server keeps the photo. */
export async function uploadPhoto(photo: Blob, onProgress: (share: number) => void, signal: AbortSignal): Promise<string> {
  const ready = await prepare(photo);
  const { id } = await upload<{ id: string }>('/images', ready, onProgress, signal);
  return id;
}
