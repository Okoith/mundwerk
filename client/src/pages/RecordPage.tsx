import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { MAX_RECORDING_SECONDS } from '../../../shared/draft.ts';
import { upload } from '../api.ts';
import { Button } from '../components/Button.tsx';
import { CircleButton } from '../components/CircleButton.tsx';
import { CameraIcon, CheckIcon, CrossIcon, MicrophoneIcon, PauseIcon, PlayIcon } from '../components/icons.tsx';
import { useToast } from '../components/Toast.tsx';
import { draftStore } from '../editor/draft.ts';
import { clock } from '../format.ts';
import { MicrophoneError, type MicrophoneProblem, Recorder } from '../recording/recorder.ts';
import { type Recording, findRecording, forgetRecording } from '../recording/storage.ts';
import { useSession } from '../session.tsx';
import { useAction } from '../useAction.ts';

type Stage =
  | { name: 'loading' | 'idle' | 'asking' }
  | { name: 'blocked'; problem: MicrophoneProblem }
  | { name: 'recording'; recorder: Recorder; isPaused: boolean; note: string }
  | { name: 'done'; recording: Recording; note: string };

const WRITE = '/neu/schreiben';

/** "Neu" leads here. Nothing is sent before someone has said so. */
export function RecordPage() {
  const user = useSession();
  const [stage, setStage] = useState<Stage>({ name: 'loading' });
  const current = useRef(stage);
  current.current = stage;
  const isGone = useRef(false);

  useEffect(() => {
    isGone.current = false;
    void findRecording(user.id).then((recording) => {
      if (isGone.current) return;
      setStage(recording ? { name: 'done', recording, note: 'Deine Aufnahme ist noch da.' } : { name: 'idle' });
    });
    return () => {
      isGone.current = true;
      // Leaving in the middle of it, for example with the back button. What was said is kept.
      if (current.current.name === 'recording') void current.current.recorder.stop();
    };
  }, []);

  async function finish(recorder: Recorder, note = '') {
    const recording = await recorder.stop();
    if (!isGone.current) setStage(recording.audio.size > 0 ? { name: 'done', recording, note } : { name: 'idle' });
  }

  async function begin(listeners: Pick<Parameters<typeof Recorder.start>[1], 'onLevel' | 'onSeconds' | 'onSilence' | 'onNotKept'>) {
    setStage({ name: 'asking' });
    const pause = (note: string) => {
      const now = current.current;
      if (now.name === 'recording') setStage({ ...now, isPaused: true, note });
    };
    try {
      const recorder = await Recorder.start(user.id, {
        ...listeners,
        onInterrupted: () => pause('Etwas anderes hat das Mikrofon gebraucht. Bis dahin ist alles da.'),
        onEnd: (reason) =>
          void finish(
            recorder,
            reason === 'full'
              ? 'Zehn Minuten sind voll, mehr passt nicht in eine Aufnahme.'
              : 'Die Aufnahme wurde unterbrochen. Bis dahin ist alles da.',
          ),
      });
      if (isGone.current) void recorder.stop().then(({ id }) => forgetRecording(id));
      else setStage({ name: 'recording', recorder, isPaused: false, note: '' });
    } catch (reason) {
      if (!isGone.current) setStage({ name: 'blocked', problem: reason instanceof MicrophoneError ? reason.problem : 'unsupported' });
    }
  }

  async function discard(id: string) {
    await forgetRecording(id);
    setStage({ name: 'idle' });
  }

  switch (stage.name) {
    case 'loading':
      return <Frame title="" />;
    case 'blocked':
      return <Blocked problem={stage.problem} onRetry={() => setStage({ name: 'idle' })} />;
    case 'done':
      return <Done key={stage.recording.id} recording={stage.recording} note={stage.note} onDiscard={() => discard(stage.recording.id)} />;
    default:
      return (
        <Microphone
          stage={stage}
          onBegin={begin}
          onPause={(recorder) => {
            recorder.pause();
            setStage({ name: 'recording', recorder, isPaused: true, note: '' });
          }}
          onResume={(recorder) => {
            if (recorder.resume()) setStage({ name: 'recording', recorder, isPaused: false, note: '' });
            else void finish(recorder, 'Das Mikrofon ist nicht mehr da. Bis dahin ist alles gespeichert.');
          }}
          onFinish={(recorder) => void finish(recorder)}
          onDiscard={async (recorder) => discard((await recorder.stop()).id)}
        />
      );
  }
}

/** Olive and full screen. Held sideways, the buttons are next to the text. */
function Frame({ title, onClose, children, actions }: { title: string; onClose?(): void; children?: ReactNode; actions?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <main className="flex min-h-0 flex-1 flex-col bg-oliv px-seite pt-[max(16px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))] text-creme [@container(max-height:480px)]:pb-4">
      <title>Rezept erzählen · Mundwerk</title>
      <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col [@container(max-height:480px)]:flex-row [@container(max-height:480px)]:gap-8">
        <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col">
          <button
            type="button"
            aria-label="Schließen"
            onClick={onClose ?? (() => void navigate('/'))}
            className="grid size-11.5 flex-none cursor-pointer place-items-center rounded-full bg-oliv-dunkel"
          >
            <CrossIcon size={20} />
          </button>
          <h1 className="mt-4.5 flex-none text-[33px] leading-[1.1] [@container(max-height:480px)]:mt-3">{title}</h1>
          <div className="mt-4 min-h-0 flex-1 overflow-y-auto text-[19px]">{children}</div>
        </div>
        {actions && (
          <div className="mx-auto flex w-full max-w-md flex-none flex-col items-center justify-center gap-3 pt-3 [@container(max-height:480px)]:w-72">{actions}</div>
        )}
      </div>
    </main>
  );
}

const BARS = 15;
const lightButton = 'flex min-h-12.5 w-full cursor-pointer items-center justify-center gap-2 rounded-knopf border-2 border-creme px-4 text-[17px] font-extrabold';

interface MicrophoneProps {
  stage: Extract<Stage, { name: 'loading' | 'idle' | 'asking' | 'recording' }>;
  onBegin(listeners: { onLevel(level: number): void; onSeconds(seconds: number): void; onSilence(is: boolean): void; onNotKept(): void }): void;
  onPause(recorder: Recorder): void;
  onResume(recorder: Recorder): void;
  onFinish(recorder: Recorder): void;
  onDiscard(recorder: Recorder): void;
}

function Microphone({ stage, onBegin, onPause, onResume, onFinish, onDiscard }: MicrophoneProps) {
  const user = useSession();
  const navigate = useNavigate();
  const [seconds, setSeconds] = useState(0);
  const [isSilent, setSilent] = useState(false);
  const [isKept, setKept] = useState(true);
  const [isLeaving, setLeaving] = useState(false);
  const [hasStarted] = useState(() => Boolean(draftStore(user.id, 'neu').load()));
  const bars = useRef<HTMLDivElement>(null);
  const levels = useRef<number[]>(Array.from({ length: BARS }, () => 0));

  // Ten times a second, so past React. The newest is on the right.
  function onLevel(level: number) {
    levels.current = [...levels.current.slice(1), level];
    [...(bars.current?.children ?? [])].forEach((bar, index) => {
      (bar as HTMLElement).style.height = `${6 + levels.current[index]! * 34}px`;
    });
  }

  if (stage.name !== 'recording') {
    return (
      <Frame
        title="Erzähl mir dein Rezept"
        actions={
          <CircleButton
            label={stage.name === 'asking' ? 'Einen Moment …' : 'Antippen und loslegen'}
            disabled={stage.name === 'asking'}
            onClick={() => onBegin({ onLevel, onSeconds: setSeconds, onSilence: setSilent, onNotKept: () => setKept(false) })}
          >
            <MicrophoneIcon size={38} />
          </CircleButton>
        }
      >
        <p className="text-salbei">
          Rede einfach drauflos, wie am Küchentisch. Versprecher und Ähs sind egal, Mundwerk macht daraus ein ordentliches Rezept.
        </p>
        <ul className="mt-5.5 flex flex-col gap-2.5 text-[17px]">
          {['Was kommt rein, und wie viel?', 'Was machst du zuerst, was danach?', 'Von wem ist das Rezept?'].map((question) => (
            <li key={question} className="rounded-[18px] rounded-bl-[4px] bg-creme/10 px-4 py-3">
              {question}
            </li>
          ))}
        </ul>
        {user.canTidy && (
          <Link to="/neu/fotos" className={`mt-5 ${lightButton}`}>
            <CameraIcon size={22} />
            Rezept fotografieren
          </Link>
        )}
        <Link to={WRITE} className={`mt-3 ${lightButton}`}>
          {hasStarted ? 'Angefangenes Rezept weiterschreiben' : 'Lieber selbst schreiben'}
        </Link>
      </Frame>
    );
  }

  const { recorder, isPaused, note } = stage;
  const left = MAX_RECORDING_SECONDS - seconds;
  function close() {
    if (!isPaused) onPause(recorder);
    setLeaving(true);
  }
  return (
    <Frame
      title={isPaused ? 'Kurze Pause' : 'Ich höre zu …'}
      onClose={close}
      actions={
        isLeaving ? (
          <div role="alertdialog" aria-label="Rückfrage" className="flex w-full flex-col gap-2.5">
            <p className="font-extrabold">Was soll mit deiner Aufnahme passieren?</p>
            <Button autoFocus onClick={() => (setLeaving(false), onResume(recorder))}>
              Weitererzählen
            </Button>
            <button type="button" className={lightButton} onClick={() => void navigate('/')}>
              Für später aufheben
            </button>
            <button type="button" className={lightButton} onClick={() => onDiscard(recorder)}>
              Verwerfen
            </button>
          </div>
        ) : (
          <>
            <div ref={bars} aria-hidden="true" className={`flex h-10 items-center gap-1.5 ${isPaused ? 'opacity-40' : ''}`}>
              {levels.current.map((_, index) => (
                <span key={index} className="h-1.5 w-1.25 rounded-full bg-kuerbis-hell" />
              ))}
            </div>
            <button type="button" className={`${lightButton} mb-1 w-auto! px-6!`} onClick={() => (isPaused ? onResume(recorder) : onPause(recorder))}>
              {isPaused ? <MicrophoneIcon size={22} /> : <PauseIcon size={20} />}
              {isPaused ? 'Weitererzählen' : 'Pause'}
            </button>
            <CircleButton label="Fertig erzählt" onClick={() => onFinish(recorder)}>
              <CheckIcon size={38} />
            </CircleButton>
          </>
        )
      }
    >
      <p role="timer" aria-label="Aufnahmedauer" className="font-serif text-[44px] leading-none tabular-nums">
        {clock(seconds)}
      </p>
      <div aria-live="polite" className="mt-4 flex flex-col gap-3 text-salbei">
        {!isKept && <Alert>Dein Handy merkt sich die Aufnahme gerade nicht. Schick sie ab, bevor du die App schließt.</Alert>}
        {note && <Alert>{note}</Alert>}
        {isSilent && !isPaused && <Alert>Ich höre gerade nichts. Ist das Mikrofon frei?</Alert>}
        {left <= 60 && !isPaused && <Alert>Noch eine Minute, dann ist die Aufnahme voll.</Alert>}
        <p>{isPaused ? 'Lass dir Zeit. Es geht weiter, wo du aufgehört hast.' : 'Erzähl in Ruhe. Was du dabei verbesserst, wird später geradegezogen.'}</p>
      </div>
    </Frame>
  );
}

function Alert({ children }: { children: ReactNode }) {
  return <p className="rounded-knopf bg-kuerbis-hell px-4 py-3 text-base font-bold text-espresso">{children}</p>;
}

function Done({ recording, note, onDiscard }: { recording: Recording; note: string; onDiscard(): Promise<void> }) {
  const { id, audio, seconds } = recording;
  const [share, setShare] = useState(0);
  const [isAsking, setAsking] = useState(false);
  const { busy, error, setError, run } = useAction();
  const sending = useRef<AbortController>(undefined);
  const navigate = useNavigate();
  const toast = useToast();
  useEffect(() => () => sending.current?.abort(), []);

  const send = () =>
    run(async () => {
      setShare(0);
      sending.current = new AbortController();
      const { signal } = sending.current;
      try {
        const reply = await upload<{ isSaved: boolean }>(`/drafts/${id}?seconds=${seconds.toFixed(1)}`, audio, setShare, signal);
        // Only now. The server has written it to its disk.
        await forgetRecording(id);
        void navigate(reply.isSaved ? `/rezepte/${id}` : `/entwurf/${id}`, { replace: true });
        if (reply.isSaved) toast('Dieses Rezept war schon gespeichert.');
      } catch (reason) {
        if (!signal.aborted) throw reason;
      }
    });

  return (
    <Frame
      title={busy ? 'Ich schicke es ab …' : 'Fertig erzählt'}
      actions={
        busy ? (
          <button type="button" className={lightButton} onClick={() => sending.current?.abort()}>
            Abbrechen
          </button>
        ) : isAsking ? (
          <div role="alertdialog" aria-label="Rückfrage" className="flex w-full flex-col gap-2.5">
            <p className="font-extrabold">Diese Aufnahme verwerfen? Sie ist dann weg.</p>
            <Button autoFocus onClick={() => setAsking(false)}>
              Behalten
            </Button>
            <button type="button" className={lightButton} onClick={() => void onDiscard()}>
              Verwerfen und neu beginnen
            </button>
          </div>
        ) : (
          <>
            <Button className="text-[17px]" onClick={() => void send()}>
              {error ? 'Noch einmal abschicken' : 'Rezept aufschreiben lassen'}
            </Button>
            <button type="button" className={lightButton} onClick={() => (setError(''), setAsking(true))}>
              Verwerfen
            </button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {note && <Alert>{note}</Alert>}
        <div role="alert" className="empty:hidden">
          {error && <Alert>{error} Deine Aufnahme bleibt auf dem Handy.</Alert>}
        </div>
        {busy ? (
          <div role="progressbar" aria-label="Hochladen" aria-valuenow={Math.round(share * 100)} className="h-3 overflow-hidden rounded-full bg-creme/20">
            <div className="h-full rounded-full bg-kuerbis" style={{ width: `${share * 100}%` }} />
          </div>
        ) : (
          <>
            <Player audio={audio} seconds={seconds} />
            <p className="text-salbei">Hör noch einmal rein, wenn du magst. Dann schreibt Mundwerk dein Rezept auf.</p>
          </>
        )}
      </div>
    </Frame>
  );
}

/** The controls of the browser do not know how long a fresh recording is, so these are our own. */
function Player({ audio, seconds }: { audio: Blob; seconds: number }) {
  const player = useRef<HTMLAudioElement>(null);
  const [isPlaying, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [isBroken, setBroken] = useState(false);
  useEffect(() => {
    const url = URL.createObjectURL(audio);
    player.current!.src = url;
    return () => URL.revokeObjectURL(url);
  }, [audio]);
  return (
    <div>
      <audio
        ref={player}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => (setPlaying(false), setPosition(0))}
        onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
        onError={() => setBroken(true)}
      />
      <button
        type="button"
        disabled={isBroken}
        onClick={() => void (isPlaying ? player.current!.pause() : player.current!.play().catch(() => setBroken(true)))}
        className="flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-karte bg-creme/10 px-4 text-left font-extrabold"
      >
        <span className="grid size-10 flex-none place-items-center rounded-full bg-creme text-oliv">
          {isPlaying ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
        </span>
        <span className="flex-1">{isPlaying ? 'Anhalten' : 'Anhören'}</span>
        <span className="font-bold tabular-nums">{isPlaying || position > 0 ? `${clock(position)} / ${clock(seconds)}` : clock(seconds)}</span>
      </button>
      {isBroken && <p className="mt-2 text-base text-salbei">Dein Handy kann sie nicht abspielen. Abschicken geht trotzdem.</p>}
    </div>
  );
}

const isApple = () => /iPhone|iPad|Macintosh/.test(navigator.userAgent);

function Blocked({ problem, onRetry }: { problem: MicrophoneProblem; onRetry(): void }) {
  return (
    <Frame
      title={problem === 'unsupported' ? 'Aufnehmen geht hier nicht' : 'Ich kann dich nicht hören'}
      actions={
        <>
          {problem !== 'unsupported' && <Button onClick={onRetry}>Noch einmal versuchen</Button>}
          <Link to={WRITE} className={lightButton}>
            Lieber selbst schreiben
          </Link>
        </>
      }
    >
      {problem === 'denied' &&
        (isApple() ? (
          <>
            <p>Mundwerk darf das Mikrofon nicht benutzen. So schaltest du es ein:</p>
            <ol className="mt-3 list-decimal space-y-1.5 pl-6 text-salbei">
              <li>Öffne die Einstellungen vom iPhone.</li>
              <li>Tippe auf Apps, dann auf Safari und dort auf Mikrofon.</li>
              <li>Wähle „Fragen“ oder „Erlauben“.</li>
              <li>Schließ Mundwerk ganz und öffne es neu.</li>
            </ol>
          </>
        ) : (
          <>
            <p>Mundwerk darf das Mikrofon nicht benutzen. So schaltest du es ein:</p>
            <ol className="mt-3 list-decimal space-y-1.5 pl-6 text-salbei">
              <li>Öffne Chrome und tippe oben rechts auf die drei Punkte, dann auf Einstellungen.</li>
              <li>Tippe auf Website-Einstellungen und dort auf Mikrofon.</li>
              <li>Steht Mundwerk unter „Blockiert“, tippe darauf und wähle „Zulassen“.</li>
            </ol>
          </>
        ))}
      {problem === 'missing' && <p>Ich finde kein Mikrofon an diesem Gerät.</p>}
      {problem === 'taken' && <p>Eine andere App benutzt gerade das Mikrofon. Beende dort den Anruf oder die Aufnahme.</p>}
      {problem === 'unsupported' && <p>Dieser Browser kann keinen Ton aufnehmen. Tippe dein Rezept ein oder nimm dein Handy.</p>}
    </Frame>
  );
}
