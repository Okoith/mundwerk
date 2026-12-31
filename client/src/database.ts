// The little that the app needs of IndexedDB. Unlike localStorage it takes files.

export const finished = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Everything that happens in "action" is kept as a whole or not at all. */
export async function transact<T>(
  { name, stores }: { name: string; stores: string[] },
  mode: IDBTransactionMode,
  action: (...stores: IDBObjectStore[]) => Promise<T>,
): Promise<T> {
  const opening = indexedDB.open(name, 1);
  opening.onupgradeneeded = () => stores.forEach((store) => opening.result.createObjectStore(store));
  const database = await finished(opening);
  try {
    const transaction = database.transaction(stores, mode);
    const done = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    // Only a completed transaction survives closing the app.
    const [result] = await Promise.all([action(...stores.map((store) => transaction.objectStore(store))), done]);
    return result;
  } finally {
    database.close();
  }
}
