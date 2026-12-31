import type { PaintingState } from '../../../shared/usage.ts';
import { request } from '../api.ts';
import { FormError } from '../components/fields.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { OptionCard } from '../components/OptionCard.tsx';
import { Page } from '../components/Page.tsx';
import { useAction } from '../useAction.ts';
import { useLoad } from '../useLoad.ts';

const pictures = (count: number) => `${count} ${count === 1 ? 'Bild' : 'Bilder'}`;

export function PicturesPage() {
  const { data, setData, error, load } = useLoad<PaintingState>('/admin/illustrations', { isChanging: ({ waiting }) => waiting > 0 });
  const { busy, error: saveError, run } = useAction();
  return (
    <Page title="Bilder" back={{ to: '/verwaltung', label: 'Verwaltung' }}>
      {data ? (
        <div className="flex flex-col gap-4">
          <p className="-mt-2 text-braun-leise">Claude stellt zu Rezepten ohne eigenes Titelfoto ein gemaltes Bild zusammen. Das kostet etwas Geld.</p>
          {(data.problem ?? data.reason) && (
            <p role="alert" className="rounded-knopf bg-kuerbis-hell px-4 py-3 font-bold wrap-anywhere text-espresso">
              {data.problem ?? data.reason}
            </p>
          )}
          <fieldset disabled={busy || (data.problem !== null && !data.isOn)}>
            <OptionCard
              type="checkbox"
              title="Bilder automatisch malen"
              checked={data.isOn}
              onChange={() => void run(async () => setData(await request<PaintingState>('PATCH', '/admin/illustrations', { isOn: !data.isOn })))}
            >
              Für neue Rezepte und nach und nach für alle vorhandenen, das neueste zuerst. Bei drei Vierteln der Obergrenze für den Monat ist Pause.
            </OptionCard>
          </fieldset>
          <FormError message={saveError} />
          <section className="rounded-karte bg-creme p-4.5 shadow-karte">
            <h2 className="text-xl">Stand</h2>
            <ul className="mt-1.5" aria-live="polite">
              <li>{pictures(data.painted)} gemalt</li>
              {data.waiting > 0 && <li>{pictures(data.waiting)} in Arbeit</li>}
              {data.failed > 0 && <li>{pictures(data.failed)} nicht geschafft. Im Rezept steht, warum.</li>}
            </ul>
          </section>
        </div>
      ) : (
        <LoadState error={error} onRetry={load} />
      )}
    </Page>
  );
}
