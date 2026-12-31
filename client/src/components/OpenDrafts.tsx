import { useEffect, useState } from 'react';
import type { DraftSummary } from '../../../shared/draft.ts';
import { clock } from '../format.ts';
import { isInProgress } from '../pages/DraftPage.tsx';
import { findPageInfo } from '../pagePhotos.ts';
import { type RecordingInfo, findRecordingInfo } from '../recording/storage.ts';
import { useSession } from '../session.tsx';
import { usePolling } from '../usePolling.ts';
import { LinkCard } from './LinkCard.tsx';
import { Pill } from './StatusPill.tsx';

const day = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** What was told or photographed and is not a recipe yet, also what is still on the phone. */
export function OpenDrafts() {
  const { id } = useSession();
  const [unsent, setUnsent] = useState<RecordingInfo>();
  const [pages, setPages] = useState<Awaited<ReturnType<typeof findPageInfo>>>();
  const { data: drafts = [] } = usePolling<DraftSummary[]>('/drafts', 5000, (list) => list.some(isInProgress));
  useEffect(() => {
    void findRecordingInfo(id).then(setUnsent);
    void findPageInfo(id).then(setPages);
  }, []);
  if (!unsent && !pages && drafts.length === 0) return null;
  return (
    <section aria-label="Offene Entwürfe" className="mb-6">
      <h2 className="mb-3 text-[23px] leading-tight">Noch nicht fertig</h2>
      <ul className="flex flex-col gap-3">
        {unsent && (
          <li>
            <LinkCard to="/neu" title="Deine Aufnahme">
              <span className="mb-1.5 block">
                {clock(unsent.seconds)} Minuten, {day.format(unsent.startedAt)} Uhr
              </span>
              <Pill look="bg-kuerbis-hell text-espresso">noch nicht abgeschickt</Pill>
            </LinkCard>
          </li>
        )}
        {pages && (
          <li>
            <LinkCard to="/neu/fotos" title="Deine Fotos">
              <span className="mb-1.5 block">
                {pages.count === 1 ? 'Ein Foto' : `${pages.count} Fotos`}, {day.format(pages.startedAt)} Uhr
              </span>
              <Pill look="bg-kuerbis-hell text-espresso">noch nicht abgeschickt</Pill>
            </LinkCard>
          </li>
        )}
        {drafts.map((draft) => (
          <li key={draft.id}>
            <LinkCard to={`/entwurf/${draft.id}`} title={draft.title || (draft.kind === 'photos' ? 'Fotografiertes Rezept' : 'Eingesprochenes Rezept')}>
              <span className="mb-1.5 block">{draft.kind === 'photos' ? 'Fotografiert' : 'Erzählt'} am {day.format(new Date(draft.createdAt))} Uhr</span>
              {isInProgress(draft) ? (
                <Pill look="bg-kuerbis-hell text-espresso">wird aufgeschrieben</Pill>
              ) : draft.status === 'asking' ? (
                <Pill look="bg-salbei text-oliv-dunkel">wartet auf deine Antwort</Pill>
              ) : draft.status === 'ready' ? (
                <Pill look="bg-salbei text-oliv-dunkel">bereit zum Prüfen</Pill>
              ) : (
                <Pill look="bg-rot text-creme">hat nicht geklappt</Pill>
              )}
            </LinkCard>
          </li>
        ))}
      </ul>
    </section>
  );
}
