import path from 'node:path';
import type { Database } from 'better-sqlite3';
import express, { type ErrorRequestHandler } from 'express';
import { securityHeaders } from './security.ts';

interface AppOptions {
  db: Database;
  clientDir: string;
}

export function createApp({ db, clientDir }: AppOptions) {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);

  app.get('/api/health', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      // Reads a real table. A plain "SELECT 1" succeeds without touching the file.
      db.prepare('SELECT count(*) FROM schema_migrations').get();
      res.json({ status: 'ok' });
    } catch (error) {
      console.error('Health check failed:', error);
      res.status(503).json({ status: 'error' });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Das gibt es hier nicht.' });
  });

  app.use(
    express.static(clientDir, {
      setHeaders(res, file) {
        // Vite puts a content hash into the names below assets/. Everything else,
        // above all the service worker, has to be checked for updates every time.
        const hashed = path.relative(clientDir, file).startsWith(`assets${path.sep}`);
        res.setHeader('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    }),
  );

  // Pages are routed in the client. A missing file must stay a 404 though, otherwise
  // the browser gets HTML where it expects a script or an image.
  app.get('/{*page}', (req, res, next) => {
    if (path.extname(req.path)) return next();
    res.set('Cache-Control', 'no-cache');
    res.sendFile('index.html', { root: clientDir });
  });

  app.use((_req, res) => {
    res.status(404).type('text').send('Nicht gefunden.');
  });

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status >= 400 && error.status < 500 ? error.status : 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: 'Da ist etwas schiefgegangen. Versuch es gleich noch einmal.' });
  };
  app.use(handleError);

  return app;
}
