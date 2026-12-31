import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { type McpHttpHandler, createMcpHandler } from '@modelcontextprotocol/server';
import { type Request as ExpressRequest, type Response as ExpressResponse, Router } from 'express';
import packageInfo from '../../package.json' with { type: 'json' };
import { HttpError } from './errors.ts';
import type { McpKeys } from './mcp-keys.ts';
import { createToolServer } from './mcp-tools.ts';
import type { PhotoUploads } from './photo-uploads.ts';
import type { Recipes } from './recipes.ts';
import { RateLimit, addressKey } from './throttle.ts';

const MINUTE = 60 * 1000;
/** One question to Claude takes several requests. */
const PER_KEY = 120;

/** A browser may only come from here. Claude's servers usually send no origin at all. */
const isClaude = (origin: string) => /^https:\/\/([a-z0-9-]+\.)*(claude\.ai|claude\.com|anthropic\.com)$/.test(origin);

interface McpOptions {
  recipes: Recipes;
  onSaved: () => void;
  keys: McpKeys;
  uploads: PhotoUploads;
  origin: string;
  wrongGuesses: RateLimit;
  now: () => number;
}

/** The endpoint for Claude: Streamable HTTP without sessions, one server object per request. */
export function createMcp({ recipes, onSaved, keys, uploads, origin, wrongGuesses, now }: McpOptions): Router {
  const perKey = new RateLimit(PER_KEY, MINUTE, now);
  const handler = createMcpHandler(
    ({ authInfo }) => createToolServer({ recipes, onSaved, uploads, origin, findAccess: () => keys.find(authInfo?.token ?? '') }, packageInfo.version),
    {
      // As much as the app may send, see api.ts.
      maxRequestBodySize: 600_000,
      // Nothing here ever changes while it runs, so there is nothing to wait for.
      maxSubscriptions: 0,
    },
  );
  const router = Router();

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.all('/', async (req, res) => {
    const from = req.headers.origin;
    if (from !== undefined && from !== origin && !isClaude(from)) {
      throw new HttpError(403, 'Von dieser Webseite aus geht das nicht.');
    }
    // Only this header counts. The session cookie is never looked at.
    const key = /^Bearer +(\S+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? '';
    const access = keys.find(key);
    if (!access) {
      // Checked first and slowed down afterwards: requests of all people come from the same
      // few addresses of Anthropic, a stranger there must not lock out a good key.
      wrongGuesses.hit(addressKey(req.ip ?? ''));
      // No "WWW-Authenticate" on purpose, although HTTP asks for it. Claude starts a login
      // with OAuth when it sees one, and there is none here. See
      // https://claude.com/docs/connectors/building/lazy-authentication
      throw new HttpError(401, 'Der Schlüssel fehlt oder gilt nicht. Einen neuen gibt es in Mundwerk unter „Mein Konto“, „Mit Claude verbinden“.');
    }
    perKey.hit(access.keyId);
    if (req.method !== 'POST') {
      res.set('Allow', 'POST');
      throw new HttpError(405, 'Hier geht nur POST.');
    }
    await forward(req, res, handler, key, origin);
  });

  // Claude looks for a login with OAuth below this path too. HTML would mislead it.
  router.use(() => {
    throw new HttpError(404, 'Das gibt es hier nicht.');
  });
  return router;
}

/** The SDK speaks the web types for requests, Express those of Node. */
async function forward(req: ExpressRequest, res: ExpressResponse, handler: McpHttpHandler, key: string, origin: string): Promise<void> {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (name !== 'cookie' && name !== 'authorization' && value !== undefined) headers.set(name, String(value));
  }
  const left = new AbortController();
  res.once('close', () => left.abort());
  const request = new Request(`${origin}/mcp`, {
    method: 'POST',
    headers,
    body: Readable.toWeb(req) as BodyInit,
    signal: left.signal,
    // Needed for a body that is still arriving, but missing in the types.
    ...{ duplex: 'half' },
  });
  const response = await handler.fetch(request, { authInfo: { token: key, clientId: 'claude', scopes: [] } });
  if (res.destroyed) return;
  res.status(response.status);
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.set({ 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  if (!response.body) {
    res.end();
    return;
  }
  // Whoever hung up needs no answer.
  await pipeline(Readable.fromWeb(response.body as ReadableStream), res).catch(() => res.destroy());
}
