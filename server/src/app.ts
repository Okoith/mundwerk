import path from 'node:path';
import express, { type ErrorRequestHandler } from 'express';
import { type ApiOptions, createApi } from './api.ts';
import { HttpError } from './errors.ts';
import { Images, createMedia } from './images.ts';
import { createMcp } from './mcp.ts';
import { McpKeys } from './mcp-keys.ts';
import { PhotoUploads, createPhotoUploadApi } from './photo-uploads.ts';
import { ConflictError, Recipes } from './recipes.ts';
import { SearchIndex } from './search.ts';
import { securityHeaders } from './security.ts';
import { Sessions } from './sessions.ts';
import { RateLimit } from './throttle.ts';

interface AppOptions extends ApiOptions {
  clientDir: string;
}

export function createApp({ clientDir, ...apiOptions }: AppOptions) {
  const app = express();
  app.disable('x-powered-by');
  // Exactly one nginx stands in front. Only the address it adds is believed.
  app.set('trust proxy', 1);
  app.use(securityHeaders);

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => {
    try {
      // Reads a real table. A plain "SELECT 1" succeeds without touching the file.
      apiOptions.db.prepare('SELECT count(*) FROM schema_migrations').get();
      res.json({ status: 'ok' });
    } catch (error) {
      console.error('Health check failed:', error);
      res.status(503).json({ status: 'error' });
    }
  });

  app.use('/api', createApi(apiOptions));

  const { db, dataDir, origin, now = Date.now } = apiOptions;
  new SearchIndex(db).rebuild();

  const uploads = new PhotoUploads(db, new Images(db, dataDir, now), now);
  const wrongGuesses = new RateLimit(20, 15 * 60 * 1000, now);
  app.use('/mcp', createMcp({ recipes: new Recipes(db, now), onSaved: () => apiOptions.services.illustrations.wake(), keys: new McpKeys(db, now), uploads, origin, wrongGuesses, now }));
  app.use('/mcp-upload', createPhotoUploadApi(uploads, wrongGuesses));
  // Claude asks here whether there is a login with OAuth. The page of the app would look like a yes.
  app.use('/.well-known', () => {
    throw new HttpError(404, 'Das gibt es hier nicht.');
  });

  const sessions = new Sessions(db, now);
  app.use(
    '/media',
    createMedia(dataDir, (req, res, next) => {
      const user = sessions.resume(req, res);
      // Whoever still has the start password does not get to see anything yet.
      if (user?.must_change_password !== 0) throw new HttpError(401, 'Melde dich bitte neu an.', { code: 'unauthenticated' });
      next();
    }),
  );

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
    if (error instanceof HttpError) {
      if (error.retryAfter) res.set('Retry-After', String(error.retryAfter));
      const current = error instanceof ConflictError ? error.current : undefined;
      res.status(error.status).json({ error: error.message, code: error.code, current });
      return;
    }
    if (error.status === 413) {
      res.status(413).json({ error: 'Das ist zu viel Text auf einmal. Kürz es bitte etwas.' });
      return;
    }
    const status = error.status >= 400 && error.status < 500 ? error.status : 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: 'Da ist etwas schiefgegangen. Versuch es gleich noch einmal.' });
  };
  app.use(handleError);

  return app;
}
