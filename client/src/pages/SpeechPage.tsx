import { useState } from 'react';
import { request } from '../api.ts';
import { FormError } from '../components/fields.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { OptionCard } from '../components/OptionCard.tsx';
import { Page } from '../components/Page.tsx';
import { Pill } from '../components/StatusPill.tsx';
import type { SpeechService } from '../../../shared/draft.ts';
import { useAction } from '../useAction.ts';
import { useLoad } from '../useLoad.ts';

interface SpeechSettings {
  service: SpeechService;
  useWordList: boolean;
  whisper: 'unloaded' | 'loaded' | 'busy' | 'unreachable';
  elevenLabsProblem: string | null;
}

const states = {
  unloaded: { label: 'bereit, schläft gerade', look: 'bg-salbei text-oliv-dunkel' },
  loaded: { label: 'bereit, Modell geladen', look: 'bg-salbei text-oliv-dunkel' },
  busy: { label: 'hört gerade zu', look: 'bg-kuerbis-hell text-espresso' },
  unreachable: { label: 'nicht erreichbar', look: 'bg-rot text-creme' },
};

export function SpeechPage() {
  const { data, setData, error, load } = useLoad<SpeechSettings>('/admin/speech');
  const { busy, error: saveError, run } = useAction();
  const [isAsking, setAsking] = useState(false);
  const change = (part: { service?: SpeechService; useWordList?: boolean }) =>
    void run(async () => {
      setAsking(false);
      setData(await request<SpeechSettings>('PATCH', '/admin/speech', part));
    });

  return (
    <Page title="Spracherkennung" back={{ to: '/verwaltung', label: 'Verwaltung' }}>
      {data ? (
        <div className="flex flex-col gap-4">
          <p className="-mt-2 text-braun-leise">Wer hört zu, wenn jemand ein Rezept erzählt? Das gilt für neue Aufnahmen.</p>
          <fieldset disabled={busy} className="flex flex-col gap-3">
            <legend className="sr-only">Dienst</legend>
            <OptionCard type="radio" name="dienst" title="Whisper" checked={data.service === 'whisper'} onChange={() => change({ service: 'whisper' })}>
              <span className="block">Läuft auf eurem Server. Aufnahmen verlassen ihn nicht.</span>
              <span className="mt-1.5 block">
                <Pill look={states[data.whisper].look}>{states[data.whisper].label}</Pill>
              </span>
              {data.whisper === 'unreachable' && (
                <span className="mt-1.5 block">Neue Aufnahmen warten kurz und lassen sich später wiederholen. Hilfe steht in docs/betrieb.md.</span>
              )}
            </OptionCard>
            <OptionCard
              type="radio"
              name="dienst"
              title="ElevenLabs"
              checked={data.service === 'elevenlabs'}
              disabled={data.elevenLabsProblem !== null}
              onChange={() => setAsking(true)}
            >
              <span className="block">Ein Dienst im Internet. Aufnahmen werden dorthin geschickt, das kostet Geld.</span>
              {data.elevenLabsProblem && <span className="mt-1.5 block font-bold">{data.elevenLabsProblem}</span>}
            </OptionCard>
          </fieldset>
          {isAsking && (
            <div role="alertdialog" aria-label="Rückfrage" className="rounded-karte bg-kuerbis-hell p-4 text-espresso">
              <p className="mb-3 font-extrabold">Neue Aufnahmen verlassen dann den Server und gehen an ElevenLabs. Wirklich umschalten?</p>
              <div className="flex flex-wrap gap-2.5 *:flex-auto">
                <button type="button" autoFocus onClick={() => setAsking(false)} className="min-h-12.5 cursor-pointer rounded-knopf bg-oliv px-4 font-extrabold text-creme">
                  Bei Whisper bleiben
                </button>
                <button
                  type="button"
                  onClick={() => change({ service: 'elevenlabs' })}
                  className="min-h-12.5 cursor-pointer rounded-knopf border-2 border-espresso px-4 font-extrabold"
                >
                  Zu ElevenLabs wechseln
                </button>
              </div>
            </div>
          )}
          <fieldset disabled={busy}>
            <OptionCard type="checkbox" title="Kurzliste für Whisper" checked={data.useWordList} onChange={() => change({ useWordList: !data.useWordList })}>
              Gibt Whisper Zutaten vor, die es sonst oft falsch versteht. Zum Vergleichen lässt sie sich ausschalten.
            </OptionCard>
          </fieldset>
          <FormError message={saveError} />
        </div>
      ) : (
        <LoadState error={error} onRetry={load} />
      )}
    </Page>
  );
}
