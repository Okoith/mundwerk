import { type ReactNode, type TouchEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { formatAmount, scale } from '../../../shared/amounts.ts';
import {
  type Cooking,
  type Timer,
  addMinute,
  countdown,
  isOver,
  leftOf,
  moreText,
  pauseTimer,
  resumeTimer,
  shortTime,
  sinceText,
  startTimer,
  takeMore,
  updateRecipe,
} from '../../../shared/cooking.ts';
import type { Duration } from '../../../shared/durations.ts';
import { LIMITS, type Recipe } from '../../../shared/recipe.ts';
import { request } from '../api.ts';
import { FormError } from '../components/fields.tsx';
import { ClockIcon, CrossIcon } from '../components/icons.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Page } from '../components/Page.tsx';
import { neededFor, useStepDetails } from '../components/StepExtras.tsx';
import { loadPhotos } from '../cooking/photos.ts';
import { unlockSound } from '../cooking/sound.ts';
import { changeCooking, changeTimer, cookingPath, overTimers, setCooking, useCooking } from '../cooking/store.ts';
import { useReturnTo } from '../history.ts';
import { ability, changePush, usePushWishes } from '../push/device.ts';
import { useAction } from '../useAction.ts';
import { keepScreenOn } from '../wakeLock.ts';

export function CookingPage() {
  const { id = '' } = useParams();
  return <OneRecipe key={id} id={id} />;
}

function OneRecipe({ id }: { id: string }) {
  const { cooking } = useCooking();
  const [parameters, setParameters] = useSearchParams();
  const wanted = Number(parameters.get('portionen'));
  const portions = Number.isInteger(wanted) && wanted >= 1 && wanted <= LIMITS.portions ? wanted : undefined;
  // A notification leads to the step of its timer.
  const wantedStep = Number(parameters.get('schritt')) - 1;
  const [error, setError] = useState('');
  const [isAsked, setAsked] = useState(false);
  const isOwn = cooking?.recipe.id === id;
  const isBusyElsewhere = cooking !== undefined && !isOwn && cooking.timers.length > 0;
  const current = useRef(cooking);
  current.current = cooking;

  const stepOf = ({ steps }: Recipe) => (Number.isInteger(wantedStep) && wantedStep >= 0 && wantedStep < steps.length ? wantedStep : 0);

  async function load() {
    setError('');
    try {
      const recipe = await request<Recipe>('GET', `/recipes/${id}`);
      const now = current.current;
      if (now?.recipe.id !== id) {
        setCooking({ recipe, portions: portions ?? recipe.basePortions, step: stepOf(recipe), timers: [], usedAt: 0, isClosed: false });
      } else if (now.recipe.updatedAt !== recipe.updatedAt) setCooking(updateRecipe(now, recipe));
    } catch (reason) {
      // With a recipe on the phone nobody needs the network.
      if (current.current?.recipe.id !== id) setError((reason as Error).message);
    }
  }

  useEffect(() => {
    if (isBusyElsewhere) return;
    if (isOwn) changeCooking({ isClosed: false, ...(portions ? { portions } : {}) });
    void load();
  }, [isAsked]);

  useEffect(() => {
    if (!isOwn || !parameters.has('schritt')) return;
    changeCooking({ step: stepOf(cooking.recipe) });
    // Otherwise a reload later on would jump back to it.
    parameters.delete('schritt');
    setParameters(parameters, { replace: true });
  }, [isOwn, parameters]);

  if (isBusyElsewhere && !isAsked) return <OtherPot cooking={cooking} onGoOn={() => (setCooking(undefined), setAsked(true))} />;
  if (isOwn && cooking.recipe.steps.length > 0) return <Kitchen cooking={cooking} />;
  return (
    <main className="relative min-h-0 flex-1 overflow-y-auto">
      <Page title="Kochmodus" back={{ to: `/rezepte/${id}`, label: 'Rezept' }}>
        {isOwn ? <p>Dieses Rezept hat keine Schritte mehr.</p> : <LoadState error={error} onRetry={() => void load()} />}
      </Page>
    </main>
  );
}

const button = 'min-h-14 flex-none cursor-pointer rounded-[18px] px-5 text-lg font-extrabold';
const dark = `${button} bg-oliv text-creme`;
const outlined = `${button} border-2 border-oliv text-oliv`;
const quiet = `${button} bg-salbei text-oliv-dunkel`;
// Not the name from 2.3, so that everybody hears about the notifications once.
const HINT = 'mundwerk:timer-hinweis';

function knowsHint(): boolean {
  try {
    return localStorage.getItem(HINT) !== null;
  } catch {
    return false;
  }
}

function OtherPot({ cooking, onGoOn }: { cooking: Cooking; onGoOn(): void }) {
  const navigate = useNavigate();
  return (
    <main className="relative min-h-0 flex-1 overflow-y-auto">
      <Page title="Da kocht noch etwas">
        <p className="mb-5 wrap-anywhere">Für „{cooking.recipe.title}“ läuft noch ein Timer. Der Kochmodus geht nur für ein Rezept auf einmal.</p>
        <div className="flex flex-col gap-3">
          <button type="button" className={dark} onClick={() => void navigate(cookingPath(cooking), { replace: true })}>
            Zurück zu „{cooking.recipe.title}“
          </button>
          <button type="button" className={outlined} onClick={onGoOn}>
            Timer beenden und das neue kochen
          </button>
        </div>
      </Page>
    </main>
  );
}

type Sheet = { name: 'ingredients' | 'hint' } | { name: 'timer'; id: string } | { name: 'leave'; isDone: boolean };

function Kitchen({ cooking }: { cooking: Cooking }) {
  const view = useCooking();
  const { now } = view;
  const { recipe, portions, step, timers } = cooking;
  const { title, steps } = recipe;
  const details = useStepDetails(recipe);
  const photoOf = useStepPhotos(cooking);
  const [sheet, setSheet] = useState<Sheet>();
  const [isScreenOn, setScreenOn] = useState(true);
  const [isNoteRead, setNoteRead] = useState(false);
  const returnToRecipe = useReturnTo(`/rezepte/${recipe.id}`);
  const turned = useRef<HTMLDivElement>(null);
  const { box, words } = useFittingText(`${step} ${steps[step]!.text}`);

  useEffect(() => keepScreenOn(setScreenOn), []);
  // Coming back from another app the iPhone may want another tap before it makes a sound.
  useEffect(() => {
    if (timers.length === 0) return;
    document.addEventListener('click', unlockSound);
    return () => document.removeEventListener('click', unlockSound);
  }, [timers.length > 0]);

  const go = (to: number) => {
    if (to >= 0 && to < steps.length) changeCooking({ step: to });
  };
  const touch = useSwipe(turned, (direction) => go(step + direction));
  useEffect(() => {
    const onKey = ({ key }: KeyboardEvent) => {
      if (!sheet && (key === 'ArrowRight' || key === 'ArrowLeft')) go(step + (key === 'ArrowRight' ? 1 : -1));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  function leave(isDone: boolean, isSure = false) {
    if (timers.length > 0 && !isSure) return setSheet({ name: 'leave', isDone });
    if (isDone) setCooking(undefined);
    else changeCooking({ timers: [], isClosed: true });
    returnToRecipe();
  }

  function start(duration: Duration) {
    unlockSound();
    changeCooking({ timers: [...timers, startTimer(crypto.randomUUID(), step, duration, Date.now())] });
    if (!knowsHint()) setSheet({ name: 'hint' });
  }

  const { text, imageId } = steps[step]!;
  const photo = imageId ? photoOf(imageId) : undefined;
  const hasPhoto = photo !== undefined;
  const needed = neededFor(details[step]!, recipe, portions);
  const own = timers.filter((timer) => timer.step === step);
  const others = timers.filter((timer) => timer.step !== step);
  const free = details[step]!.durations.filter((duration) => !own.some((timer) => timer.text === duration.text));
  const timerCount = own.length + free.length;
  const fitsBeside = timerCount === 1 || (timerCount === 2 && !hasPhoto && needed.length === 0);
  const over = overTimers(view);
  const openTimer = sheet?.name === 'timer' ? timers.find((timer) => timer.id === sheet.id) : undefined;
  const isCovered = over.length > 0 || (sheet !== undefined && (sheet.name !== 'timer' || openTimer !== undefined));
  const isLast = step === steps.length - 1;

  return (
    <main className="relative min-h-0 flex-1 overflow-hidden bg-beige [container-type:size]">
      <title>{`${title} kochen · Mundwerk`}</title>
      <h1 className="sr-only">{title} kochen</h1>
      <div ref={turned} className="cook-turn overflow-hidden">
        <div className="flex size-full" inert={isCovered} {...touch}>
          {hasPhoto ? (
            <img src={photo || undefined} alt={photo ? `Foto zu Schritt ${step + 1}` : ''} className="h-full w-[38%] flex-none bg-linie object-cover" />
          ) : (
            needed.length > 0 && (
              <aside
                aria-label={`Zutaten für Schritt ${step + 1}`}
                className="h-full w-[34%] flex-none overflow-y-auto bg-oliv py-6 pr-5 pl-[max(20px,var(--cook-start))] text-creme"
              >
                <h2 className="mb-3 text-[21px] leading-tight">Dafür brauchst du</h2>
                <ul>
                  {needed.map(({ index, amount, name }) => (
                    <li key={index} className="border-t border-creme/25 py-2 text-lg leading-snug wrap-anywhere hyphens-auto">
                      {amount && <b className="font-extrabold">{amount} </b>}
                      {name}
                    </li>
                  ))}
                </ul>
              </aside>
            )
          )}
          <div
            className={`flex min-w-0 flex-1 flex-col pt-[max(12px,var(--cook-top))] pr-[max(20px,var(--cook-end))] pb-[max(14px,var(--cook-bottom))] ${hasPhoto || needed.length > 0 ? 'pl-5' : 'pl-[max(24px,var(--cook-start))]'}`}
          >
            <div className="flex flex-none items-center gap-2.5">
              <p aria-live="polite" className="flex-none rounded-full bg-kuerbis px-3.5 py-1 font-extrabold text-espresso">
                Schritt {step + 1} von {steps.length}
              </p>
              <p className="min-w-0 flex-1 truncate text-[15px] text-braun-leise">{title}</p>
              {recipe.ingredients.length > 0 && (
                <button type="button" onClick={() => setSheet({ name: 'ingredients' })} className="min-h-11.5 flex-none cursor-pointer rounded-full bg-creme px-4 font-bold text-oliv">
                  Alle Zutaten
                </button>
              )}
              <button
                type="button"
                aria-label="Kochmodus beenden"
                onClick={() => leave(false)}
                className="grid size-11.5 flex-none cursor-pointer place-items-center rounded-full bg-creme"
              >
                <CrossIcon size={20} />
              </button>
            </div>

            <div ref={box} data-step-text tabIndex={-1} className="my-2 flex min-h-0 flex-1 flex-col overflow-y-auto">
              <div className="my-auto">
                <p ref={words} className="cook-text font-serif leading-tight whitespace-pre-line wrap-anywhere">
                  {text}
                </p>
                {hasPhoto && needed.length > 0 && (
                  <ul aria-label={`Zutaten für Schritt ${step + 1}`} className="mt-3 flex flex-wrap gap-1.5">
                    {needed.map(({ index, amount, name }) => (
                      <li key={index} className="rounded-[14px] bg-salbei px-3 py-0.5 text-base wrap-anywhere text-oliv-dunkel">
                        {amount && <b className="font-extrabold">{amount} </b>}
                        {name}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {others.length > 0 && (
              <ul aria-label="Timer in anderen Schritten" className="mb-2 flex flex-none flex-wrap gap-2">
                {others.map((timer) => (
                  <li key={timer.id}>
                    <button type="button" onClick={() => go(timer.step)} className="min-h-11 cursor-pointer rounded-full bg-kuerbis-hell px-4 font-extrabold tabular-nums text-espresso">
                      Schritt {timer.step + 1}: {timerText(timer, now)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!isScreenOn && !isNoteRead && (
              <p role="status" className="mb-2 flex flex-none items-center gap-3 text-[15px] font-bold text-rot">
                <span className="min-w-0 flex-1">Dein Bildschirm kann gleich ausgehen. Stell ihn in den Einstellungen länger an.</span>
                <button type="button" onClick={() => setNoteRead(true)} className="min-h-11 min-w-11 cursor-pointer px-2 text-oliv underline">
                  Ok
                </button>
              </p>
            )}

            <div className="flex flex-none flex-wrap items-center gap-2.5">
              {step > 0 && (
                <button type="button" onClick={() => go(step - 1)} className={outlined}>
                  Zurück
                </button>
              )}
              {timerCount > 0 && (
                <div
                  role="group"
                  aria-label="Timer"
                  className={`order-first flex basis-full flex-wrap gap-2 ${fitsBeside ? '[@container(min-width:700px)]:order-none [@container(min-width:700px)]:basis-auto' : ''}`}
                >
                  {own.map((timer) => (
                    <button
                      key={timer.id}
                      type="button"
                      aria-label={`Timer ${timer.text}, ${timerText(timer, now)}`}
                      onClick={() => setSheet({ name: 'timer', id: timer.id })}
                      className={`${button} flex items-center gap-2 bg-kuerbis-hell tabular-nums text-espresso`}
                    >
                      <ClockIcon size={22} />
                      {timerText(timer, now)}
                    </button>
                  ))}
                  {free.map((duration) => (
                    <button key={duration.text} type="button" onClick={() => start(duration)} className={quiet}>
                      Timer {shortTime(duration.seconds)}
                    </button>
                  ))}
                </div>
              )}
              <button type="button" onClick={() => (isLast ? leave(true) : go(step + 1))} className={`${dark} ml-auto min-w-32`}>
                {isLast ? 'Fertig' : 'Weiter'}
              </button>
            </div>
          </div>
        </div>

        {over.length > 0 ? (
          <Alarm timers={over} now={now} />
        ) : openTimer ? (
          <TimerSheet timer={openTimer} now={now} onClose={() => setSheet(undefined)} />
        ) : sheet?.name === 'ingredients' ? (
          <Cover label="Alle Zutaten" onClose={() => setSheet(undefined)}>
            <p className="mb-2 text-braun-leise">Für {portions === 1 ? 'eine Portion' : `${portions} Portionen`}</p>
            <ul className="gap-x-8 [@container(min-width:560px)]:columns-2">
              {recipe.ingredients.map((ingredient, index) => (
                <li key={index} className="flex break-inside-avoid gap-3 border-t border-linie py-2 text-lg leading-snug">
                  <b className="w-24 flex-none font-extrabold">{formatAmount(scale(ingredient, recipe.basePortions, portions))}</b>
                  <span className="min-w-0 flex-1 wrap-anywhere hyphens-auto">{ingredient.name}</span>
                </li>
              ))}
            </ul>
          </Cover>
        ) : sheet?.name === 'hint' ? (
          <TimerHint onClose={() => setSheet(undefined)} />
        ) : (
          sheet?.name === 'leave' && (
            <Question text={timers.length === 1 ? 'Ein Timer läuft noch.' : `${timers.length} Timer laufen noch.`} more="Sie klingeln nicht mehr, wenn du jetzt aufhörst.">
              <button type="button" autoFocus className={dark} onClick={() => setSheet(undefined)}>
                Weiterkochen
              </button>
              <button type="button" className={outlined} onClick={() => leave(sheet.isDone, true)}>
                Timer beenden und aufhören
              </button>
            </Question>
          )
        )}
      </div>
    </main>
  );
}

const timerText = (timer: Timer, now: number) =>
  isOver(timer, now) ? 'Zeit ist um!' : `${timer.endsAt === null ? 'Pause, ' : ''}noch ${countdown(leftOf(timer, now))}`;

/** Lies over the step, which stays as it is. */
function Cover({ label, onClose, children }: { label: string; onClose(): void; children: ReactNode }) {
  return (
    <section
      role="dialog"
      aria-label={label}
      className="absolute inset-0 flex flex-col bg-creme pt-[max(12px,var(--cook-top))] pr-[max(20px,var(--cook-end))] pb-[max(14px,var(--cook-bottom))] pl-[max(24px,var(--cook-start))]"
    >
      <div className="flex flex-none items-center gap-3">
        <h2 className="min-w-0 flex-1 text-[23px]">{label}</h2>
        <button type="button" autoFocus onClick={onClose} className={dark}>
          Schließen
        </button>
      </div>
      <div className="mt-2 min-h-0 flex-1 overflow-y-auto">{children}</div>
    </section>
  );
}

function Question({ text, more, children }: { text: string; more: string; children: ReactNode }) {
  return (
    <section
      role="alertdialog"
      aria-label="Rückfrage"
      className="absolute inset-0 flex flex-col justify-center gap-4 overflow-y-auto bg-creme py-4 pr-[max(24px,var(--cook-end))] pl-[max(24px,var(--cook-start))]"
    >
      <p className="font-serif text-[26px] leading-tight">{text}</p>
      <p className="max-w-2xl text-lg">{more}</p>
      <div className="flex flex-wrap gap-3">{children}</div>
    </section>
  );
}

/** Said once, at the first timer. */
function TimerHint({ onClose }: { onClose(): void }) {
  const wishes = usePushWishes();
  const { busy, error, run } = useAction();
  const can = ability();
  const isOn = wishes?.timers === true;
  const isOffered = can === 'yes' && wishes !== undefined && !isOn;
  function close() {
    try {
      localStorage.setItem(HINT, 'gesehen');
    } catch {
      // Then it is said again next time.
    }
    onClose();
  }
  const more = isOn
    ? 'Ist das Handy gesperrt oder eine andere App offen, kann der Timer nicht zuverlässig klingeln. Dann bekommst du eine Mitteilung. Ist das Handy stumm, bleibt sie still.'
    : `Ist das Handy gesperrt oder eine andere App offen, kann der Timer nicht zuverlässig klingeln. ${
        isOffered
          ? 'Schalte dafür Mitteilungen ein. Ist das Handy stumm, bleiben auch sie still.'
          : can === 'install'
            ? 'Vom Home-Bildschirm aus geht es mit Mitteilungen. Wie das geht, steht unter „Mein Konto“.'
            : 'Kommst du zurück, siehst du, was abgelaufen ist und seit wann.'
      }`;
  return (
    <Question text="Lass Mundwerk offen, solange ein Timer läuft." more={more}>
      <FormError message={error} />
      {isOffered && (
        <button
          type="button"
          disabled={busy}
          className={`${dark} disabled:opacity-60`}
          onClick={() => run(async () => (await changePush({ timers: true, recipes: wishes?.recipes ?? false, shopping: wishes?.shopping ?? false }), close()))}
        >
          Mitteilungen einschalten
        </button>
      )}
      <button type="button" autoFocus className={isOffered ? outlined : dark} onClick={close}>
        Verstanden
      </button>
    </Question>
  );
}

function TimerSheet({ timer, now, onClose }: { timer: Timer; now: number; onClose(): void }) {
  const { id, step, text, endsAt } = timer;
  return (
    <Cover label={`Timer zu Schritt ${step + 1}`} onClose={onClose}>
      <p className="text-lg text-braun-leise">{text}</p>
      <p role="timer" className="mt-1 mb-4 font-serif text-[64px] leading-none tabular-nums">
        {countdown(leftOf(timer, now))}
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={quiet} onClick={() => changeTimer(id, endsAt === null ? resumeTimer : pauseTimer)}>
          {endsAt === null ? 'Weiterlaufen lassen' : 'Pause'}
        </button>
        <button type="button" className={quiet} onClick={() => changeTimer(id, addMinute)}>
          + 1 Minute
        </button>
        <button type="button" className={outlined} onClick={() => (changeTimer(id, () => undefined), onClose())}>
          Timer beenden
        </button>
      </div>
    </Cover>
  );
}

/** Fills the screen, so that it can be seen from the other end of the kitchen. */
function Alarm({ timers, now }: { timers: Timer[]; now: number }) {
  return (
    <section
      role="alertdialog"
      aria-label="Zeit ist um"
      className="absolute inset-0 flex flex-col overflow-y-auto bg-kuerbis py-4 pr-[max(24px,var(--cook-end))] pl-[max(24px,var(--cook-start))] text-espresso"
    >
      <div className="my-auto">
        <p className="mb-3 font-serif text-[clamp(40px,15cqmin,96px)] leading-none">Zeit ist um!</p>
        <ul className="flex flex-col gap-5">
          {timers.map((timer) => (
            <li key={timer.id}>
              <p className="text-xl font-extrabold">
                Schritt {timer.step + 1}: {timer.text}
              </p>
              <p className="mb-2.5 text-lg">Abgelaufen {sinceText(-leftOf(timer, now))}</p>
              <div className="flex flex-wrap gap-3">
                <button type="button" className={dark} onClick={() => changeTimer(timer.id, () => undefined)}>
                  Ausschalten
                </button>
                {timer.more > 0 && (
                  <button type="button" className={`${button} bg-creme text-oliv`} onClick={() => (unlockSound(), changeTimer(timer.id, takeMore))}>
                    {moreText(timer.more)}
                  </button>
                )}
                <button type="button" className={`${button} bg-creme text-oliv`} onClick={() => (unlockSound(), changeTimer(timer.id, addMinute))}>
                  + 1 Minute
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/**
 * Loads the photos of all steps, the one on screen first. Returns the address of one, an
 * empty one while it is on its way, and nothing if it cannot be had right now.
 */
function useStepPhotos({ recipe, step }: Cooking): (imageId: string) => string | undefined {
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(new Map());
  const [isLoading, setLoading] = useState(true);
  const all = recipe.steps.flatMap(({ imageId }) => imageId ?? []);
  useEffect(() => {
    const made: string[] = [];
    let isGone = false;
    const load = async () => {
      setLoading(true);
      const first = recipe.steps[step]?.imageId;
      const isComplete = await loadPhotos(first ? [first, ...all] : all, (id, photo) => {
        if (isGone) return;
        const url = URL.createObjectURL(photo);
        made.push(url);
        setUrls((current) => new Map(current).set(id, url));
      });
      if (isGone) return;
      setLoading(false);
      if (!isComplete) window.addEventListener('online', load, { once: true });
    };
    void load();
    return () => {
      isGone = true;
      window.removeEventListener('online', load);
      for (const url of made) URL.revokeObjectURL(url);
    };
  }, [all.join()]);
  return (id) => urls.get(id) ?? (isLoading ? '' : undefined);
}

const SMALLEST = 20;

/** Makes the text smaller until it fits, but never too small to be read from a distance. Then it scrolls. */
function useFittingText(content: string) {
  const box = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const [outer, inner] = [box.current, words.current];
      if (!outer || !inner) return;
      inner.style.fontSize = '';
      let size = parseFloat(getComputedStyle(inner).fontSize);
      while (outer.scrollHeight > outer.clientHeight && size > SMALLEST) {
        size = Math.max(SMALLEST, size - 2);
        inner.style.fontSize = `${size}px`;
      }
    };
    fit();
    box.current!.scrollTop = 0;
    // Turning the phone, a timer that needs a line, or a photo that arrives.
    const observer = new ResizeObserver(fit);
    observer.observe(box.current!);
    void document.fonts.ready.then(fit);
    return () => observer.disconnect();
  }, [content]);
  return { box, words };
}

const SWIPE = 50;

/** Sideways as one sees it, also when the page is turned. */
function useSwipe(turned: React.RefObject<HTMLDivElement | null>, onSwipe: (direction: 1 | -1) => void) {
  const from = useRef<{ x: number; y: number }>(undefined);
  return {
    onTouchStart: ({ touches }: TouchEvent) => {
      from.current = touches.length === 1 ? { x: touches[0]!.clientX, y: touches[0]!.clientY } : undefined;
    },
    onTouchEnd: ({ changedTouches }: TouchEvent) => {
      const start = from.current;
      from.current = undefined;
      if (!start) return;
      const [right, down] = [changedTouches[0]!.clientX - start.x, changedTouches[0]!.clientY - start.y];
      const frame = turned.current!.getBoundingClientRect();
      const isTurned = frame.height > frame.width;
      const [along, across] = isTurned ? [down, right] : [right, down];
      if (Math.abs(along) > SWIPE && Math.abs(along) > 1.5 * Math.abs(across)) onSwipe(along < 0 ? 1 : -1);
    },
  };
}
