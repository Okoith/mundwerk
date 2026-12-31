import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';

/** What the fake answers with. A string is sent as it is, everything else as JSON. */
export interface FakeAnswer {
  data?: unknown;
  stop?: string;
  tokens?: { input: number; output: number };
  /** An error instead of an answer. */
  status?: number;
  type?: string;
  details?: object;
  headers?: Record<string, string>;
  /** Ends the connection in the middle of the answer. */
  breaks?: boolean;
  /** Waits for this before the answer goes on. */
  until?: Promise<unknown>;
}

export interface FakeRequest {
  key: string | undefined;
  model: string;
  system: string;
  max_tokens: number;
  /** The text alone. Photos are in `images`, as they were sent. */
  messages: { role: string; content: string }[];
  images: { media_type: string; data: string }[];
  output_config: { effort: string; format: { type: string; schema: Record<string, any> } };
}

/** The events of https://platform.claude.com/docs/en/build-with-claude/streaming, as far as the SDK needs them. */
export async function sendAnswer(res: http.ServerResponse, answer: FakeAnswer): Promise<void> {
  const { data = {}, stop = 'end_turn', tokens = { input: 6000, output: 900 }, status, breaks, until } = answer;
  if (status) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'request-id': 'req_test', ...answer.headers });
    // The message repeats content on purpose, it must not appear in the log.
    res.end(JSON.stringify({ type: 'error', error: { type: answer.type ?? 'api_error', message: 'GEHEIMER TEXT', details: answer.details } }));
    return;
  }
  const send = (type: string, event: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...event })}\n\n`);
  const text = typeof data === 'string' ? data : JSON.stringify(data);
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'request-id': 'req_test' });
  const usage = { input_tokens: tokens.input, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  send('message_start', { message: { id: 'msg_test', type: 'message', role: 'assistant', model: 'fake', content: [], stop_reason: null, stop_sequence: null, usage } });
  send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
  send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: text.slice(0, 10) } });
  await until;
  if (breaks) {
    // What was sent has to get out first.
    await new Promise((resolve) => setTimeout(resolve, 20));
    return void res.destroy();
  }
  send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: text.slice(10) } });
  send('content_block_stop', { index: 0 });
  send('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: tokens.output } });
  send('message_stop', {});
  res.end();
}

export async function readRequest(req: http.IncomingMessage): Promise<FakeRequest> {
  let body = '';
  for await (const chunk of req.setEncoding('utf8')) body += chunk;
  const request = JSON.parse(body);
  const blocks: { type: string; text?: string; source?: FakeRequest['images'][number] }[] = request.messages.flatMap(({ content }: { content: unknown }) => (Array.isArray(content) ? content : []));
  for (const message of request.messages) {
    if (Array.isArray(message.content)) message.content = blocks.map(({ text }) => text ?? '').join('');
  }
  return { key: req.headers.authorization?.replace('Bearer ', ''), ...request, images: blocks.flatMap(({ source }) => source ?? []) };
}

/** Takes the place of the paid API. Set "answer" to what the next calls get. */
export async function fakeClaude(t: TestContext) {
  const fake = {
    requests: [] as FakeRequest[],
    answer: (_request: FakeRequest, _count: number): FakeAnswer => ({}),
    options: { apiKey: 'sk-test', model: 'claude-sonnet-5-6', baseURL: '', pauses: [1, 1] },
  };
  const server = http.createServer(async (req, res) => {
    const request = await readRequest(req);
    fake.requests.push(request);
    await sendAnswer(res, fake.answer(request, fake.requests.length));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  fake.options.baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return fake;
}

/** An invented recipe as Claude would answer for the text below. */
export const SAID =
  'Also für vier Personen, äh, nimmst du 250 Gramm Mondmehl und 40, nee, 60 Milliliter Oliven. Das Mehl sieben, die Hälfte vom Öl dazu und zehn Minuten ruhen lassen. Dann mit dem Rest und etwas Sternensalz braten. Das dauert eine halbe Stunde.';

export const heardRecipe = (changes: object = {}) => ({
  title: 'Mondfladen',
  titleWasSaid: false,
  description: null,
  minutes: { value: 30, quote: 'Das dauert eine halbe Stunde' },
  portions: { value: 4, quote: 'für vier Personen' },
  tags: ['Schnell'],
  ingredients: [
    { name: 'Mondmehl', amount: 250, unit: 'g', quote: '250 Gramm Mondmehl' },
    { name: 'Olivenöl', amount: 60, unit: 'ml', quote: '40, nee, 60 Milliliter Oliven' },
    { name: 'Sternensalz', amount: null, unit: 'g', quote: 'etwas Sternensalz' },
    { name: 'Kometenstaub', amount: null, unit: 'g', quote: null },
  ],
  steps: [
    {
      text: 'Das Mehl sieben, das Öl dazugeben und 10 Minuten ruhen lassen.',
      quote: 'Das Mehl sieben, die Hälfte vom Öl dazu und zehn Minuten ruhen lassen.',
      ingredients: [{ index: 0, share: 1 }, { index: 1, share: 0.5 }],
    },
    {
      text: 'Mit dem restlichen Öl und Sternensalz braten.',
      quote: 'Das hat niemand gesagt.',
      ingredients: [{ index: 1, share: 0.5 }, { index: 2, share: null }],
    },
  ],
  corrections: [{ heard: 'Oliven', understood: 'Olivenöl' }],
  questions: [],
  ...changes,
});

/** An invented page, written down as Claude would do it. */
export const PAGE = `Mondfladen
Für 4 Personen
250 g Mondmehl
½ TL Sternensalz
2 cups Buttermilch
1 Tasse (240 ml) Wasser
2[unleserlich] g Nebelzucker
etwas Öl
Den Teig verkneten und 1 Stunde ruhen lassen.
Bei 180 °C 20-25 Min. backen. [unleserlich] servieren.`;

export const pageRecipe = (changes: object = {}) => ({
  pages: [PAGE],
  recipes: ['Mondfladen'],
  title: 'Mondfladen',
  titleWasSaid: true,
  description: null,
  minutes: null,
  portions: { value: 4, quote: 'Für 4 Personen' },
  tags: [],
  ingredients: [
    { name: 'Mondmehl', amount: 250, unit: 'g', quote: '250 g Mondmehl' },
    { name: 'Sternensalz', amount: 0.5, unit: 'TL', quote: '½ TL Sternensalz' },
    { name: 'Buttermilch', amount: 480, unit: 'ml', quote: '2 cups Buttermilch' },
    { name: 'Wasser', amount: 240, unit: 'ml', quote: '1 Tasse (240 ml) Wasser' },
    { name: 'Nebelzucker', amount: 2, unit: 'g', quote: '2[unleserlich] g Nebelzucker' },
    { name: 'Öl', amount: null, unit: 'g', quote: 'etwas Öl' },
  ],
  steps: [
    { text: 'Den Teig kneten und 60 Minuten ruhen lassen.', quote: 'Den Teig verkneten und 1 Stunde ruhen lassen.', ingredients: [{ index: 0, share: 1 }] },
    { text: 'Bei 180 °C 20 bis 25 Minuten backen.', quote: 'Bei 180 °C 20-25 Min. backen.', ingredients: [] },
  ],
  questions: [],
  ...changes,
});
