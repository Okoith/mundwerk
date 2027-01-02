import { useEffect } from 'react';
import { LATEST_UPDATES } from '../../../shared/news.ts';
import { Page } from '../components/Page.tsx';
import { markNewsRead } from '../news.ts';
import { useSession } from '../session.tsx';

// The day is the same everywhere, whatever the clock of the phone says.
const day = new Intl.DateTimeFormat('de-DE', { dateStyle: 'long', timeZone: 'UTC' });

export function NewsPage() {
  const { id } = useSession();
  useEffect(() => markNewsRead(id), [id]);
  return (
    <Page title="Neu in Mundwerk" back={{ to: '/konto', label: 'Mein Konto' }}>
      {LATEST_UPDATES.map(({ version, date, points }) => (
        <section key={version} className="mb-4 rounded-karte bg-creme p-4.5 shadow-karte">
          <h2 className="text-xl leading-tight">
            <time dateTime={date}>{day.format(new Date(date))}</time>
          </h2>
          <p className="mb-2.5 text-[15px] text-braun-leise">Version {version}</p>
          <ul className="list-disc space-y-2 pl-5 marker:text-kuerbis">
            {points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </section>
      ))}
    </Page>
  );
}
