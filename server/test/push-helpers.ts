import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import type { PushMessage, PushWishes } from '../../shared/push.ts';
import { ORIGIN, type Phone, startApi } from './api-helpers.ts';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
/** Noon in Germany. */
export const NOON = Date.UTC(2026, 0, 5, 11);

/** The part of a browser that receives: has its own keys and can read what was sent to it. */
export function createReceiver(host = 'fcm.googleapis.com') {
  const curve = createECDH('prime256v1');
  const publicKey = curve.generateKeys();
  const secret = randomBytes(16);
  const endpoint = `https://${host}/wp/${randomUUID()}`;
  return {
    endpoint,
    subscription: { endpoint, keys: { p256dh: publicKey.toString('base64url'), auth: secret.toString('base64url') } },
    /** RFC 8291 and RFC 8188 from the side of the browser, without the library that encrypts. */
    read(body: Uint8Array): PushMessage {
      const data = Buffer.from(body);
      const [salt, sender, content] = [data.subarray(0, 16), data.subarray(21, 21 + data[20]!), data.subarray(21 + data[20]!)];
      const info = Buffer.concat([Buffer.from('WebPush: info\0'), publicKey, sender]);
      const input = Buffer.from(hkdfSync('sha256', curve.computeSecret(sender), secret, info, 32));
      const derive = (label: string, length: number) => Buffer.from(hkdfSync('sha256', input, salt, Buffer.from(`Content-Encoding: ${label}\0`), length));
      const cipher = createDecipheriv('aes-128-gcm', derive('aes128gcm', 16), derive('nonce', 12));
      cipher.setAuthTag(content.subarray(-16));
      const text = Buffer.concat([cipher.update(content.subarray(0, -16)), cipher.final()]).toString();
      return JSON.parse(text.slice(0, text.lastIndexOf('}') + 1)) as PushMessage;
    },
  };
}

export interface Request {
  endpoint: string;
  headers: Record<string, string>;
  body: Uint8Array;
  redirect: string | undefined;
}

/** Takes the place of Apple and Google. Nothing leaves this computer. */
function createServiceDouble() {
  const requests: Request[] = [];
  const double = {
    requests,
    answer: (_endpoint: string): Response | Promise<Response> => new Response(null, { status: 201 }),
    post: (async (url: URL, init: RequestInit) => {
      requests.push({ endpoint: String(url), headers: init.headers as Record<string, string>, body: init.body as Uint8Array, redirect: init.redirect });
      return double.answer(String(url));
    }) as unknown as typeof fetch,
  };
  return double;
}

export async function start(t: TestContext) {
  const service = createServiceDouble();
  const api = await startApi(t, { push: { origin: ORIGIN, post: service.post } });
  api.clock.time = NOON;
  const { push } = api.services;
  /** Lets time pass. The own timer of the server goes by the real clock, so it is called here. */
  const pass = async (time: number) => {
    api.clock.time += time;
    push.wake();
    await settle();
  };
  /** Until nothing is on its way any more. */
  const settle = async () => {
    for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setImmediate(resolve));
    await push.stop();
    push.start();
    await push.stop();
    push.start();
  };
  async function subscriber(name: string, wishes: Partial<PushWishes> = { timers: true, recipes: true }, options = {}) {
    const person = await api.member(name, options);
    const receiver = createReceiver();
    const { status } = await person.device.send('PUT', '/push/device', { subscription: receiver.subscription, ...wishes });
    assert.equal(status, 200);
    const received = () => service.requests.filter(({ endpoint }) => endpoint === receiver.endpoint).map(({ body }) => receiver.read(body));
    return { ...person, receiver, received };
  }
  const write = async (phone: Phone, title: string, id = randomUUID()) => {
    const recipe = { title, description: '', minutes: null, basePortions: 4, tags: [], coverImageId: null, ingredients: [], steps: [{ text: 'Rühren.', imageId: null, ingredients: [] }] };
    const { status, body } = await phone.send('PUT', `/recipes/${id}`, { baseVersion: null, recipe });
    assert.equal(status, 200);
    return { id, updatedAt: body.updatedAt as string, recipe };
  };
  return { ...api, service, pass, settle, subscriber, write };
}
