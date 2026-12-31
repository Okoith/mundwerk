// Stands in for Whisper. Everything it "hears" is invented.
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

const said =
  'Also, heute gibt es Mondeier. Du nimmst vier Eier und schlägst sie in die Pfanne. Dann streust du Schnittlauch drüber, wie viel du magst.';

http
  .createServer(async (req, res) => {
    if (req.url === '/health') return res.end(JSON.stringify({ status: 'ok', loaded: false, busy: false }));
    let size = 0;
    for await (const chunk of req) size += (chunk as Buffer).length;
    const send = (event: object) => res.write(`${JSON.stringify(event)}\n`);
    send({ type: 'waiting' });
    for (const done of [2, 5, 8]) {
      send({ type: 'progress', done, duration: 10, seconds: done / 10 });
      await sleep(200);
    }
    if (size < 100) send({ type: 'error', code: 'unreadable' });
    else send({ type: 'result', text: said, duration: 10, seconds: 1 });
    res.end();
  })
  .listen(Number(process.env.PORT), '127.0.0.1');
