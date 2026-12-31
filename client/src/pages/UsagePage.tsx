import { type FormEvent, useState } from 'react';
import type { AiUsage, MonthUsage } from '../../../shared/usage.ts';
import { request } from '../api.ts';
import { Button } from '../components/Button.tsx';
import { FormError, TextField } from '../components/fields.tsx';
import { LoadState } from '../components/LoadState.tsx';
import { Page } from '../components/Page.tsx';
import { useToast } from '../components/Toast.tsx';
import { useAction } from '../useAction.ts';
import { useLoad } from '../useLoad.ts';

const dollars = (value: number) => {
  // "0,00 $" would look as if nothing had been used.
  if (value > 0 && value < 0.01) return 'unter 0,01 $';
  return `${value.toFixed(2).replace('.', ',')} $`;
};
const monthName = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const calls = (count: number) => `${count} ${count === 1 ? 'Aufruf' : 'Aufrufe'}`;

export function UsagePage() {
  const { data, setData, error, load } = useLoad<AiUsage>('/admin/ai-usage');
  return (
    <Page title="KI-Verbrauch" back={{ to: '/verwaltung', label: 'Verwaltung' }}>
      {data ? <Overview usage={data} onChange={setData} /> : <LoadState error={error} onRetry={load} />}
    </Page>
  );
}

function Overview({ usage, onChange }: { usage: AiUsage; onChange(usage: AiUsage): void }) {
  const [current, ...earlier] = usage.months as [MonthUsage, ...MonthUsage[]];
  const share = usage.monthLimit > 0 ? Math.min(current.cost / usage.monthLimit, 1) : 1;
  return (
    <div className="flex flex-col gap-5">
      <p className="-mt-2 text-braun-leise">
        Claude macht aus Erzähltem ein Rezept, räumt im Editor auf und malt Bilder.
        <span className="block wrap-anywhere">Modell: {usage.model}</span>
      </p>
      {(usage.problem ?? usage.lastFailure) && (
        <p role="alert" className="rounded-knopf bg-kuerbis-hell px-4 py-3 font-bold wrap-anywhere text-espresso">
          {usage.problem ?? usage.lastFailure}
        </p>
      )}
      <section className="rounded-karte bg-creme p-4.5 shadow-karte">
        <h2 className="text-xl">{nameOf(current)}</h2>
        <p className="mt-1">
          <b className="font-extrabold">{dollars(current.cost)}</b> von {dollars(usage.monthLimit)}
        </p>
        <div role="progressbar" aria-label="Verbrauch in diesem Monat" aria-valuenow={Math.round(share * 100)} className="mt-2 h-3 overflow-hidden rounded-full bg-linie">
          <div className="h-full rounded-full bg-kuerbis" style={{ width: `${share * 100}%` }} />
        </div>
        <People month={current} />
      </section>
      <Limits usage={usage} onChange={onChange} />
      {earlier.length > 0 && (
        <section>
          <h2 className="mb-2.5 text-xl">Frühere Monate</h2>
          <div className="flex flex-col gap-3">
            {earlier.map((month) => (
              <details key={month.month} className="rounded-karte bg-creme px-4.5 shadow-karte">
                <summary className="flex min-h-13 cursor-pointer items-center justify-between gap-3 font-bold">
                  <span>{nameOf(month)}</span>
                  <span>{dollars(month.cost)}</span>
                </summary>
                <div className="pb-3.5">
                  <People month={month} />
                </div>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

const nameOf = ({ month }: MonthUsage) => monthName.format(new Date(`${month}-01T00:00:00Z`));

function People({ month }: { month: MonthUsage }) {
  if (month.people.length === 0) return <p className="mt-3 text-braun-leise">Noch nichts verbraucht.</p>;
  return (
    <>
      <ul className="mt-2 divide-y divide-linie">
        {month.people.map(({ id, name, isPainted, calls: count, cost }) => (
          <li key={id ?? String(isPainted)} className="flex items-baseline justify-between gap-3 py-2">
            <span className="min-w-0 wrap-anywhere">{name ?? (isPainted ? 'Automatisch gemalte Bilder' : 'Proben und gelöschte Konten')}</span>
            <span className="flex-none text-[15px] text-braun-leise">
              {calls(count)}, {dollars(cost)}
            </span>
          </li>
        ))}
      </ul>
      {month.hasEstimate && (
        <p className="mt-1 text-[15px] text-braun-leise">Ein Aufruf wurde unterbrochen. Er zählt mit dem, was er höchstens gekostet haben kann.</p>
      )}
    </>
  );
}

function Limits({ usage, onChange }: { usage: AiUsage; onChange(usage: AiUsage): void }) {
  const [month, setMonth] = useState(String(usage.monthLimit).replace('.', ','));
  const [day, setDay] = useState(String(usage.dayLimit));
  const { busy, error, setError, run } = useAction();
  const toast = useToast();

  function save(event: FormEvent) {
    event.preventDefault();
    const [monthLimit, dayLimit] = [Number(month.trim().replace(',', '.') || NaN), Number(day.trim() || NaN)];
    if (Number.isNaN(monthLimit) || Number.isNaN(dayLimit)) return setError('Schreib in beide Felder eine Zahl, zum Beispiel 8 und 20.');
    void run(async () => {
      onChange(await request<AiUsage>('PATCH', '/admin/ai-usage', { monthLimit, dayLimit }));
      toast('Obergrenzen gespeichert.');
    });
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-3.5">
      <h2 className="text-xl">Obergrenzen</h2>
      <TextField
        label="Dollar im Monat, für alle zusammen"
        hint="Vor jedem Aufruf wird geprüft, ob er im teuersten Fall noch hineinpasst. Deshalb kann kurz vor der Grenze schon Schluss sein."
        inputMode="decimal"
        autoComplete="off"
        maxLength={6}
        value={month}
        onChange={(event) => setMonth(event.target.value)}
      />
      <TextField label="Aufrufe je Person und Tag" hint="Automatisch gemalte Bilder zählen hier nicht mit, „Neu malen“ schon." inputMode="numeric" autoComplete="off" maxLength={3} value={day} onChange={(event) => setDay(event.target.value)} />
      <FormError message={error} />
      <Button type="submit" disabled={busy}>
        {busy ? 'Einen Moment …' : 'Obergrenzen speichern'}
      </Button>
    </form>
  );
}
