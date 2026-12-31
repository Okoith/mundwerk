import type { ShoppingChange, ShoppingState } from '../../../shared/shopping.ts';
import { finished, transact } from '../database.ts';

// A database of its own, so that nothing about photos and recordings has to change.
const SHOPPING = { name: 'mundwerk-einkauf', stores: ['listen', 'aenderungen'] };

let count = 0;
const allOf = (userId: string) => IDBKeyRange.bound([userId], [userId, []]);

/** The last known list of an account, and what has not reached the server yet. */
export async function readList(userId: string): Promise<{ state: ShoppingState | undefined; changes: ShoppingChange[] }> {
  return transact(SHOPPING, 'readwrite', async (lists, changes) => {
    // The list of someone else can be loaded again. What they have not sent yet cannot.
    const others = (await finished(lists!.getAllKeys())).filter((key) => key !== userId);
    for (const key of others) lists!.delete(key);
    const state = (await finished(lists!.get(userId))) as ShoppingState | undefined;
    return { state, changes: (await finished(changes!.getAll(allOf(userId)))) as ShoppingChange[] };
  });
}

/** Survives closing the app from here on. */
export async function keepChange(userId: string, change: ShoppingChange): Promise<void> {
  count += 1;
  const key = [userId, Date.now(), count];
  await transact(SHOPPING, 'readwrite', (_, changes) => finished(changes!.put(change, key)));
}

/** What the server says now, and which changes it has made. */
export async function keepState(userId: string, state: ShoppingState, arrived: Set<string>): Promise<void> {
  await transact(SHOPPING, 'readwrite', async (lists, changes) => {
    lists!.put(state, userId);
    const range = allOf(userId);
    const [keys, values] = [await finished(changes!.getAllKeys(range)), (await finished(changes!.getAll(range))) as ShoppingChange[]];
    values.forEach(({ id }, index) => arrived.has(id) && changes!.delete(keys[index]!));
  });
}

export async function forgetList(userId: string): Promise<void> {
  await transact(SHOPPING, 'readwrite', async (lists, changes) => {
    lists!.delete(userId);
    await finished(changes!.delete(allOf(userId)));
  });
}
