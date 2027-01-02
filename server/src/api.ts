import type { Database } from 'better-sqlite3';
import express, { type NextFunction, type RequestHandler, type Response, Router } from 'express';
import { pdfFileName } from '../../shared/pdf.ts';
import { InputError, isId, parseRecipe, readTagName, textKey } from '../../shared/recipe.ts';
import { type AiUsage, MAX_DAY_LIMIT, MAX_MONTH_LIMIT, type PaintingState } from '../../shared/usage.ts';
import { HttpError } from './errors.ts';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  UNKNOWN_USER_HASH,
  createStartPassword,
  hashPassword,
  verifyPassword,
} from './passwords.ts';
import type { Drafts } from './drafts.ts';
import { Images } from './images.ts';
import { McpKeys } from './mcp-keys.ts';
import type { Push } from './push.ts';
import { createPdf, describeRecipe, readPortions } from './recipe-pdf.ts';
import { draftPhotosPath, originalsPath } from './paths.ts';
import { Recipes } from './recipes.ts';
import type { ShoppingLists } from './shopping.ts';
import type { Services } from './services.ts';
import { Sessions } from './sessions.ts';
import { describeForAdmins } from './stage-messages.ts';
import { LoginThrottle } from './throttle.ts';
import type { TidyJobs } from './tidy.ts';
import { type User, Users, cleanName } from './users.ts';

export interface ApiOptions {
  db: Database;
  dataDir: string;
  origin: string;
  now?: () => number;
  services: Services;
}

const currentUser = (res: Response) => res.locals.user as User;

const describeAccount = (user: User) => ({
  id: user.id,
  name: user.name,
  isAdmin: user.is_admin === 1,
  mustChangePassword: user.must_change_password === 1,
});

const describeUser = (user: User) => ({
  id: user.id,
  name: user.name,
  isAdmin: user.is_admin === 1,
  status: user.active === 0 ? 'locked' : user.must_change_password === 1 ? 'waiting' : 'active',
});

function readNewPassword(input: unknown): string {
  const password = typeof input === 'string' ? input : '';
  if ([...password].length < MIN_PASSWORD_LENGTH) {
    throw new HttpError(400, `Das Passwort ist zu kurz. Es braucht mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`);
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new HttpError(400, `Das Passwort ist zu lang. Höchstens ${MAX_PASSWORD_LENGTH} Zeichen gehen.`);
  }
  return password;
}

/** All routes below /api except health. */
export function createApi({ db, dataDir, origin, now = Date.now, services }: ApiOptions): Router {
  const users = new Users(db);
  const sessions = new Sessions(db, now);
  const recipes = new Recipes(db, now);
  const images = new Images(db, dataDir, now);
  const mcpKeys = new McpKeys(db, now);
  const throttle = new LoginThrottle(now);
  const api = Router();
  /** `canTidy` keeps a button away that could not do anything. */
  const describeSession = (user: User) => ({ ...describeAccount(user), canTidy: !services.writer.problem });

  api.use((req, _res, next) => {
    const reads = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (!reads && req.headers.origin !== origin) {
      throw new HttpError(403, 'Diese Anfrage kam nicht aus Mundwerk. Öffne die App neu und versuch es noch einmal.');
    }
    next();
  });

  // Before the session check, so that a route without "await" checks the rights and
  // acts on them in one go. Two admins can then never remove each other at once.
  // A recipe at all its limits has about 150,000 characters of up to three bytes.
  api.use(['/recipes', '/tidy', '/shopping', '/push'], express.json({ limit: '600kb' }));
  api.use(express.json({ limit: '10kb' }), (req, _res, next) => {
    req.body ??= {};
    next();
  });

  api.post('/login', async (req, res) => {
    const name = typeof req.body.name === 'string' ? req.body.name : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!name.trim() || !password) throw new HttpError(400, 'Gib deinen Namen und dein Passwort ein.');
    const wrong = new HttpError(401, 'Name oder Passwort stimmt nicht. Schau noch einmal genau hin.');
    if (name.length > 200 || password.length > MAX_PASSWORD_LENGTH) throw wrong;

    const found = users.byName(name);
    // The same work for an unknown name, otherwise the response time would tell.
    const matches = await throttle.guard(
      textKey(name),
      req.ip ?? '',
      async () => (await verifyPassword(password, found?.password_hash ?? UNKNOWN_USER_HASH)) && Boolean(found),
    );
    if (!found || !matches) throw wrong;

    // Read again, an admin may have changed the account during the calculation.
    const user = users.byId(found.id);
    if (!user || user.password_hash !== found.password_hash) throw wrong;
    // Only said to someone who knows the password.
    if (user.active === 0) throw new HttpError(403, 'Dein Konto ist gesperrt. Frag in der Familie, wer die Konten verwaltet.');
    sessions.end(req, res);
    sessions.start(res, user.id);
    res.json(describeSession(user));
  });

  // Works without a session too, the result is the same.
  api.post('/logout', (req, res) => {
    sessions.end(req, res);
    res.status(204).end();
  });

  // Everything below needs a session.
  const requireSession: RequestHandler = (req, res, next) => {
    const user = sessions.resume(req, res);
    if (!user) throw new HttpError(401, 'Melde dich bitte neu an.', { code: 'unauthenticated' });
    res.locals.user = user;
    next();
  };
  api.use(requireSession);

  api.get('/session', (_req, res) => {
    res.json(describeSession(currentUser(res)));
  });

  api.post('/password', async (req, res) => {
    const user = currentUser(res);
    const password = readNewPassword(req.body.password);
    if (user.must_change_password === 1) {
      // These sessions always come from a login with the start password moments ago,
      // so it is not asked again. It just must not stay in use.
      if (await verifyPassword(password, user.password_hash)) {
        throw new HttpError(400, 'Das ist noch das Startpasswort. Denk dir ein eigenes aus.');
      }
    } else {
      const current = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
      if (!current) throw new HttpError(400, 'Gib auch dein bisheriges Passwort ein.');
      const matches = await throttle.guard(
        textKey(user.name),
        req.ip ?? '',
        async () => current.length <= MAX_PASSWORD_LENGTH && verifyPassword(current, user.password_hash),
      );
      if (!matches) throw new HttpError(400, 'Das bisherige Passwort stimmt nicht.');
    }
    const hash = await hashPassword(password);
    // If an admin set a start password or locked the account meanwhile, that wins.
    if (sessions.resume(req, res)?.password_hash !== user.password_hash) {
      throw new HttpError(401, 'Melde dich bitte neu an.', { code: 'unauthenticated' });
    }
    const before = sessions.hashOf(req);
    const keptSession = sessions.start(res, user.id);
    services.push.move(before, keptSession);
    users.setPassword(user.id, hash, { isStartPassword: false, keptSession });
    res.json(describeSession(users.byId(user.id)!));
  });

  // Everything below needs an own password.
  api.use((_req, res, next) => {
    if (currentUser(res).must_change_password === 1) {
      throw new HttpError(403, 'Leg zuerst dein eigenes Passwort fest.', { code: 'password_change_required' });
    }
    next();
  });

  api.use('/recipes', createRecipeApi(recipes, services, dataDir));
  api.use('/drafts', createDraftApi(services.drafts, dataDir));
  api.use('/tidy', createTidyApi(services.tidyJobs));
  api.use('/shopping', createShoppingApi(services.shopping));
  api.use('/push', createPushApi(services.push, sessions));

  api.post('/images', async (req, res) => {
    const id = await images.add(req, currentUser(res));
    if (id) res.status(201).json({ id });
  });

  api.get('/search', (req, res) => {
    // Twice the same parameter would arrive as a list.
    const { q } = req.query;
    res.json(typeof q === 'string' ? recipes.search(q) : []);
  });

  api.get('/favorites', (_req, res) => {
    res.json(recipes.favorites(currentUser(res)));
  });

  for (const method of ['put', 'delete'] as const) {
    api[method]('/favorites/:id', (req, res) => {
      recipes.setFavorite(req.params.id!, currentUser(res), method === 'put');
      res.status(204).end();
    });
  }

  api.get('/tags', (_req, res) => {
    res.json(recipes.tags());
  });

  api.get('/mcp-keys', (_req, res) => {
    res.json(mcpKeys.list(currentUser(res)));
  });

  api.post('/mcp-keys', (req, res) => {
    res.status(201).json(mcpKeys.create(currentUser(res), req.body.name));
  });

  api.delete('/mcp-keys/:id', (req, res) => {
    mcpKeys.revoke(currentUser(res), req.params.id);
    res.status(204).end();
  });

  api.use('/admin', createAdminApi(users, sessions, recipes, services));

  api.use(() => {
    throw new HttpError(404, 'Das gibt es hier nicht.');
  });
  return api;
}

/** Notifications. There is no id of a device to ask for: it is always the phone that is asking. */
function createPushApi(push: Push, sessions: Sessions): Router {
  const router = Router();
  router.get('/', (req, res) => {
    res.json(push.state(sessions.hashOf(req)));
  });
  router.put('/device', (req, res) => {
    push.register(sessions.hashOf(req), currentUser(res), req.body);
    res.json(push.state(sessions.hashOf(req)));
  });
  router.delete('/device', (req, res) => {
    push.unregister(sessions.hashOf(req));
    res.json(push.state(sessions.hashOf(req)));
  });
  router.put('/timers', (req, res) => {
    push.setTimers(sessions.hashOf(req), req.body);
    res.status(204).end();
  });
  router.post('/test', async (req, res) => {
    await push.test(sessions.hashOf(req));
    res.status(204).end();
  });
  return router;
}

function createShoppingApi(shopping: ShoppingLists): Router {
  const router = Router();
  /** Phones on a shared list ask every few seconds, so there is only an answer if something has changed. */
  router.get('/', (req, res) => {
    if (req.query.open === '1') shopping.see(currentUser(res));
    const state = shopping.getIfChanged(req.query.version, currentUser(res));
    if (state) res.json(state);
    else res.status(204).end();
  });
  router.delete('/', (_req, res) => {
    shopping.clear(currentUser(res));
    res.json(shopping.get(currentUser(res)));
  });
  router.put('/recipes/:id', (req, res) => {
    shopping.setRecipe(req.params.id, (req.body as Record<string, unknown>).portions, currentUser(res));
    res.json(shopping.get(currentUser(res)));
  });
  router.delete('/recipes/:id', (req, res) => {
    shopping.removeRecipe(req.params.id, currentUser(res));
    res.json(shopping.get(currentUser(res)));
  });
  router.get('/people', (_req, res) => {
    res.json(shopping.people(currentUser(res)));
  });
  router.post('/invites', (req, res) => {
    shopping.invite((req.body as Record<string, unknown>).userId, currentUser(res));
    res.json(shopping.get(currentUser(res)));
  });
  router.delete('/invites/:id', (req, res) => {
    shopping.withdraw(req.params.id, currentUser(res));
    res.json(shopping.get(currentUser(res)));
  });
  router.post('/invites/:id/accept', (req, res) => {
    shopping.accept(req.params.id, currentUser(res));
    res.json(shopping.get(currentUser(res)));
  });
  router.post('/invites/:id/decline', (req, res) => {
    shopping.decline(req.params.id, currentUser(res));
    res.json(shopping.get(currentUser(res)));
  });
  router.post('/leave', (_req, res) => {
    shopping.leave(currentUser(res));
    res.json(shopping.get(currentUser(res)));
  });
  /** What a phone did meanwhile, perhaps without a network. */
  router.post('/changes', (req, res) => {
    const dropped = shopping.apply((req.body as Record<string, unknown>).changes, currentUser(res));
    res.json({ state: shopping.get(currentUser(res)), dropped });
  });
  return router;
}

/** Photos of a page. Not for keeping on the phone: the right to see them can end. */
function sendPage(res: Response, file: string, root: string, next: NextFunction): void {
  res.sendFile(file, { root, cacheControl: false, headers: { 'Cache-Control': 'private, no-cache' } }, (error) => {
    // Cut off by the phone while sending needs no answer.
    if (!error || res.headersSent) return;
    next((error as { status?: number }).status === 404 ? new HttpError(404, 'Dieses Foto gibt es nicht mehr.') : error);
  });
}

function createRecipeApi(recipes: Recipes, { drafts, illustrations, originals, onSaved }: Services, dataDir: string): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(recipes.list());
  });

  router.get('/:id', (req, res) => {
    res.json(recipes.get(req.params.id, currentUser(res)));
  });

  // Nothing is kept, and only whoever is logged in gets it. There is no link for others.
  router.get('/:id/pdf', async (req, res) => {
    const recipe = recipes.get(req.params.id, currentUser(res));
    const job = describeRecipe(recipe, readPortions(req.query.portions, recipe.basePortions), dataDir);
    const pdf = await createPdf(job, dataDir, () => req.socket.destroyed);
    if (!pdf || req.socket.destroyed) return;
    res.attachment(pdfFileName(recipe.title)).type('application/pdf').send(pdf);
  });

  // Creates and changes. A repeated request has the same effect as a single one.
  router.put('/:id', (req, res) => {
    const { id } = req.params;
    const { baseVersion = null, recipe, keepOriginal } = req.body as { baseVersion?: unknown; recipe?: unknown; keepOriginal?: unknown };
    if (!isId(id) || (baseVersion !== null && typeof baseVersion !== 'string')) {
      throw new HttpError(400, 'Das Rezept kam unvollständig an. Versuch es noch einmal.');
    }
    // An app from before 1.5.0 knows no photos, one from before 1.5.1 no description,
    // one from before 1.7.0 no ingredients per step.
    const saved = recipes.richParts(id);
    const knows = (field: string) => Object.hasOwn(Object(recipe), field);
    const steps = (Object(recipe) as { steps?: unknown }).steps;
    const knowsStepIngredients = !Array.isArray(steps) || steps.every((step) => Object.hasOwn(Object(step), 'ingredients'));
    const lost =
      saved.hasImages && !knows('coverImageId')
        ? 'Fotos'
        : saved.hasDescription && !knows('description')
          ? 'eine Beschreibung'
          : saved.hasStepIngredients && !knowsStepIngredients
            ? 'Zutaten bei den Schritten'
            : '';
    if (lost) {
      throw new HttpError(400, `Dieses Rezept hat ${lost}. Lade dafür zuerst unter „Mein Konto“ die neue Version. Deine Eingaben bleiben da.`);
    }
    try {
      const user = currentUser(res);
      const content = parseRecipe(recipe);
      // A recipe that was told or photographed has the id of its draft.
      drafts.save(id, keepOriginal, user, () => recipes.save(id, baseVersion, content, user));
      onSaved();
      res.json(recipes.get(id, user));
    } catch (error) {
      if (error instanceof InputError) throw new HttpError(400, error.message);
      throw error;
    }
  });

  router.delete('/:id', (req, res) => {
    recipes.remove(req.params.id, currentUser(res));
    res.status(204).end();
  });

  router.get('/:id/originals/:photo', (req, res, next) => {
    sendPage(res, originals.find(req.params.id, req.params.photo, currentUser(res)), originalsPath(dataDir), next);
  });

  router.delete('/:id/originals', (req, res) => {
    originals.remove(req.params.id, currentUser(res));
    res.json(recipes.get(req.params.id, currentUser(res)));
  });

  router.post('/:id/illustration', (req, res) => {
    illustrations.repaint(req.params.id, currentUser(res));
    res.status(202).json(recipes.get(req.params.id, currentUser(res)));
  });

  router.delete('/:id/illustration', (req, res) => {
    illustrations.remove(req.params.id, currentUser(res));
    res.json(recipes.get(req.params.id, currentUser(res)));
  });

  return router;
}

function createDraftApi(drafts: Drafts, dataDir: string): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(drafts.list(currentUser(res)));
  });

  router.get('/:id', (req, res) => {
    res.json(drafts.get(req.params.id, currentUser(res)));
  });

  // The body is the recording. Sending it twice has the same effect as once.
  router.post('/:id', async (req, res) => {
    const { id } = req.params;
    if (!isId(id)) throw new HttpError(400, 'Die Aufnahme kam unvollständig an. Versuch es noch einmal.');
    const seconds = Number(req.query.seconds);
    const added = await drafts.add(req, id, seconds > 0 && seconds < 24 * 60 * 60 ? seconds : null, currentUser(res));
    if (added) res.status(201).json(added);
  });

  // One photo of a page. Sending it twice has the same effect as once.
  router.post('/:id/photos/:photo', async (req, res) => {
    const { id, photo } = req.params;
    if (!isId(id) || !isId(photo)) throw new HttpError(400, 'Das Foto kam unvollständig an. Versuch es noch einmal.');
    const added = await drafts.addPhoto(req, id, photo, currentUser(res));
    if (added) res.status(201).json(added);
  });

  // All photos are there. The body says which ones count and in which order.
  router.post('/:id/photos', (req, res) => {
    res.status(202).json(drafts.beginPhotos(req.params.id, req.body.photos, currentUser(res)));
  });

  router.get('/:id/photos/:photo', (req, res, next) => {
    sendPage(res, drafts.findPhoto(req.params.id, req.params.photo, currentUser(res)), draftPhotosPath(dataDir), next);
  });

  router.post('/:id/choice', (req, res) => {
    drafts.choose(req.params.id, req.body.recipe, currentUser(res));
    res.json(drafts.get(req.params.id, currentUser(res)));
  });

  router.post('/:id/retry', (req, res) => {
    drafts.retry(req.params.id, currentUser(res));
    res.json(drafts.get(req.params.id, currentUser(res)));
  });

  router.post('/:id/text', (req, res) => {
    drafts.useText(req.params.id, currentUser(res));
    res.json(drafts.get(req.params.id, currentUser(res)));
  });

  router.delete('/:id', (req, res) => {
    drafts.remove(req.params.id, currentUser(res));
    res.status(204).end();
  });

  return router;
}

function createTidyApi(jobs: TidyJobs): Router {
  const router = Router();

  // The recipe as it is in the editor, saved or not. Sending it twice is paid once.
  router.put('/:id', (req, res) => {
    const { id } = req.params;
    if (!isId(id)) throw new HttpError(400, 'Das kam unvollständig an. Versuch es noch einmal.');
    try {
      res.status(201).json(jobs.add(id, parseRecipe(req.body.recipe, { needsTitle: false }), currentUser(res)));
    } catch (error) {
      if (error instanceof InputError) throw new HttpError(400, error.message);
      throw error;
    }
  });

  router.get('/:id', (req, res) => {
    res.json(jobs.get(req.params.id, currentUser(res)));
  });

  router.delete('/:id', (req, res) => {
    jobs.remove(req.params.id, currentUser(res));
    res.status(204).end();
  });

  return router;
}

function createAdminApi(users: Users, sessions: Sessions, recipes: Recipes, { settings, transcribers, usage, writer, illustrations }: Services): Router {
  const admin = Router();

  const requireAdmin = (user: User | undefined) => {
    if (user?.is_admin !== 1) {
      throw new HttpError(403, 'Das darf nur, wer Admin ist.', { code: 'admin_required' });
    }
  };
  admin.use((_req, res, next) => {
    requireAdmin(currentUser(res));
    next();
  });

  const findUser = (id: string): User => {
    const user = users.byId(id);
    if (!user) throw new HttpError(404, 'Dieses Konto gibt es nicht.');
    return user;
  };

  admin.get('/users', (_req, res) => {
    res.json(users.list().map(describeUser));
  });

  admin.post('/users', async (req, res) => {
    const name = cleanName(req.body.name);
    users.requireFreeName(name);
    const startPassword = createStartPassword();
    const hash = await hashPassword(startPassword);
    // The rights may be gone after the calculation.
    requireAdmin(sessions.resume(req, res));
    const user = users.create(name, hash, false);
    res.status(201).json({ user: describeUser(user), startPassword });
  });

  admin.patch('/users/:id', (req, res) => {
    const user = findUser(req.params.id);
    const { name, active, isAdmin } = req.body as Record<string, unknown>;
    for (const value of [active, isAdmin]) {
      if (value !== undefined && typeof value !== 'boolean') throw new HttpError(400, 'Diese Änderung geht so nicht.');
    }
    // Whoever acts here is an active admin, so there is always at least one left.
    if (user.id === currentUser(res).id) {
      if (active === false) throw new HttpError(400, 'Dich selbst kannst du nicht sperren.');
      if (isAdmin === false) throw new HttpError(400, 'Dir selbst kannst du das Admin-Recht nicht entziehen.');
    }
    if (name !== undefined) users.rename(user.id, cleanName(name));
    if (typeof isAdmin === 'boolean') users.setAdmin(user.id, isAdmin);
    if (typeof active === 'boolean') users.setActive(user.id, active);
    res.json(describeUser(findUser(user.id)));
  });

  admin.post('/users/:id/start-password', async (req, res) => {
    const user = findUser(req.params.id);
    if (user.id === currentUser(res).id) {
      throw new HttpError(400, 'Dein eigenes Passwort änderst du unter „Mein Konto".');
    }
    const startPassword = createStartPassword();
    const hash = await hashPassword(startPassword);
    requireAdmin(sessions.resume(req, res));
    users.setPassword(user.id, hash, { isStartPassword: true });
    res.json({ user: describeUser(findUser(user.id)), startPassword });
  });

  const describeSpeech = async () => ({
    service: settings.get('speechService'),
    useWordList: settings.get('useWordList'),
    whisper: await transcribers.whisper.state(),
    /** Why it cannot be chosen, or null. Never says anything about the key itself. */
    elevenLabsProblem: transcribers.elevenlabs.problem ?? null,
  });

  admin.get('/speech', async (_req, res) => {
    res.json(await describeSpeech());
  });

  admin.patch('/speech', async (req, res) => {
    const { service, useWordList } = req.body as Record<string, unknown>;
    if (service !== undefined && service !== 'whisper' && service !== 'elevenlabs') throw new HttpError(400, 'Diesen Dienst gibt es nicht.');
    if (useWordList !== undefined && typeof useWordList !== 'boolean') throw new HttpError(400, 'Diese Änderung geht so nicht.');
    if (service === 'elevenlabs' && transcribers.elevenlabs.problem) throw new HttpError(400, transcribers.elevenlabs.problem);
    const user = currentUser(res);
    if (service !== undefined) settings.set('speechService', service, user);
    if (useWordList !== undefined) settings.set('useWordList', useWordList, user);
    res.json(await describeSpeech());
  });

  const describeUsage = (): AiUsage => ({
    model: writer.claude.model,
    problem: writer.problem ?? null,
    lastFailure: describeForAdmins(usage.lastError()),
    monthLimit: settings.get('monthLimit'),
    dayLimit: settings.get('dayLimit'),
    months: usage.months(),
  });

  admin.get('/ai-usage', (_req, res) => {
    res.json(describeUsage());
  });

  admin.patch('/ai-usage', (req, res) => {
    const { monthLimit, dayLimit } = req.body as Record<string, unknown>;
    if (monthLimit !== undefined && !(typeof monthLimit === 'number' && monthLimit >= 0 && monthLimit <= MAX_MONTH_LIMIT)) {
      throw new HttpError(400, `Die Obergrenze im Monat muss zwischen 0 und ${MAX_MONTH_LIMIT} $ liegen.`);
    }
    if (dayLimit !== undefined && !(Number.isInteger(dayLimit) && (dayLimit as number) >= 0 && (dayLimit as number) <= MAX_DAY_LIMIT)) {
      throw new HttpError(400, `Die Aufrufe am Tag müssen eine ganze Zahl von 0 bis ${MAX_DAY_LIMIT} sein.`);
    }
    const user = currentUser(res);
    if (monthLimit !== undefined) settings.set('monthLimit', Math.round((monthLimit as number) * 100) / 100, user);
    if (dayLimit !== undefined) settings.set('dayLimit', dayLimit as number, user);
    if (monthLimit !== undefined) illustrations.retryNow();
    res.json(describeUsage());
  });

  const describePictures = (): PaintingState => ({ ...illustrations.state(), problem: writer.problem ?? null });

  admin.get('/illustrations', (_req, res) => {
    res.json(describePictures());
  });

  admin.patch('/illustrations', (req, res) => {
    const { isOn } = req.body as Record<string, unknown>;
    if (typeof isOn !== 'boolean') throw new HttpError(400, 'Diese Änderung geht so nicht.');
    if (isOn && writer.problem) throw new HttpError(409, writer.problem);
    illustrations.setAutomatic(isOn, currentUser(res));
    res.json(describePictures());
  });

  admin.get('/categories', (_req, res) => {
    res.json(recipes.categories());
  });

  admin.patch('/categories/:id', (req, res) => {
    let name: string;
    try {
      name = readTagName((req.body as Record<string, unknown>).name);
    } catch (error) {
      if (error instanceof InputError) throw new HttpError(400, error.message);
      throw error;
    }
    if (!name) throw new HttpError(400, 'Trag eine Kategorie ein.');
    recipes.renameCategory(req.params.id, name);
    res.json(recipes.categories());
  });

  admin.post('/categories/:id/merge', (req, res) => {
    const { into } = req.body as Record<string, unknown>;
    recipes.mergeCategory(req.params.id, typeof into === 'string' ? into : '');
    res.json(recipes.categories());
  });

  admin.delete('/categories/:id', (req, res) => {
    recipes.removeCategory(req.params.id);
    res.json(recipes.categories());
  });

  admin.get('/trash', (_req, res) => {
    res.json(recipes.trash());
  });

  admin.post('/trash/:id/restore', (req, res) => {
    recipes.restore(req.params.id);
    illustrations.wake();
    res.status(204).end();
  });

  return admin;
}
