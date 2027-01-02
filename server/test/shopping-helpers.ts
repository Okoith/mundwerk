import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import type { ShoppingState } from '../../shared/shopping.ts';
import { type Phone, startApi } from './api-helpers.ts';

export type Full = Required<ShoppingState>;

export const note = (title: string, ingredients: object[] = [{ amount: 500, unit: 'g', name: 'Mehl' }]) => ({ title, description: '', minutes: null, basePortions: 4, tags: [], coverImageId: null, ingredients, steps: [] });

/** Two people with a list each, and short ways to change them. */
export async function market(t: TestContext, options?: Parameters<typeof startApi>[1]) {
  const api = await startApi(t, options);
  const [cook, other] = [await api.member('Topflappen'), await api.member('Nudelholz')];
  async function save(title: string, ingredients?: object[], who: Phone = cook, id: string = randomUUID(), baseVersion: string | null = null) {
    api.clock.time += 1000;
    const { status, body } = await who.send('PUT', `/recipes/${id}`, { baseVersion, recipe: note(title, ingredients) });
    assert.equal(status, 200, JSON.stringify(body));
    return body as { id: string; updatedAt: string };
  }
  const put = (id: string, portions: unknown = 4, who: Phone = cook) => who.send('PUT', `/shopping/recipes/${id}`, { portions });
  const state = async (who: Phone = cook): Promise<Full> => (await who.send('GET', '/shopping')).body;
  /** Only what is on it. */
  const list = async (who: Phone = cook) => {
    const { recipes, items, ticks } = await state(who);
    return { recipes, items, ticks };
  };
  const send = (changes: unknown, who: Phone = cook) => who.send('POST', '/shopping/changes', { changes });
  const add = (text: string, itemId: string = randomUUID(), id: string = randomUUID()) => ({ id, type: 'add', item: { id: itemId, text } });
  const tick = (key: string, amounts = {}, id: string = randomUUID()) => ({ id, type: 'tick', key, amounts });
  /** One asks, the other says yes. */
  async function share(from: Phone, to: Phone & { id: string }) {
    assert.equal((await from.send('POST', '/shopping/invites', { userId: to.id })).status, 200);
    const { id } = (await state(to)).sharing.invitations.at(-1)!;
    const reply = await to.send('POST', `/shopping/invites/${id}/accept`);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
  }
  return { ...api, share, cook, other, save, put, state, list, send, add, tick };
}
