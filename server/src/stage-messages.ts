import type { DraftKind } from '../../shared/draft.ts';
import type { StageError } from './errors.ts';

type Code = StageError['code'];

const HERE = 'Deine Aufnahme ist noch da.';
const ADMIN = 'Sag in der Familie Bescheid, wer Mundwerk verwaltet.';

/** For recordings. What went wrong while tidying up is below. */
const LISTENING: Record<Code, string> = {
  listening_unavailable: `Die Spracherkennung antwortet gerade nicht. ${HERE} Versuch es in ein paar Minuten noch einmal.`,
  listening_died: `Beim Zuhören ist die Spracherkennung ausgefallen. ${HERE} Versuch es noch einmal.`,
  listening_failed: `Das Zuhören hat nicht geklappt. ${HERE} Versuch es noch einmal.`,
  recording_unreadable: 'Diese Aufnahme lässt sich nicht lesen. Verwirf sie und erzähl das Rezept noch einmal.',
  recording_too_long: 'Die Aufnahme ist zu lang. Höchstens 10 Minuten gehen. Verwirf sie und erzähl das Rezept in zwei Teilen.',
  recording_gone: 'Die Aufnahme gibt es nicht mehr, weil Mundwerk auf einen früheren Stand zurückgesetzt wurde. Verwirf den Entwurf und erzähl das Rezept noch einmal.',
  nothing_heard: 'In der Aufnahme war nichts zu verstehen. Versuch es noch einmal oder verwirf sie und sprich näher am Handy.',
  service_key_missing: `Für ElevenLabs fehlt der Schlüssel auf dem Server. ${HERE} ${ADMIN}`,
  service_key_invalid: `ElevenLabs nimmt den Schlüssel nicht an. ${HERE} ${ADMIN}`,
  service_unavailable: `ElevenLabs antwortet gerade nicht. ${HERE} Versuch es in ein paar Minuten noch einmal.`,
};

const TIDYING: Record<Code, string> = {
  tidy_month_limit: `Für diesen Monat ist das Geld fürs Aufräumen aufgebraucht. ${ADMIN}`,
  tidy_day_limit: 'Für heute hast du oft genug aufräumen lassen. Morgen geht es wieder.',
  tidy_key_missing: `Das Aufräumen ist auf dem Server nicht eingerichtet. ${ADMIN}`,
  tidy_key_invalid: `Claude nimmt den Schlüssel vom Server nicht an. ${ADMIN}`,
  tidy_billing: `Bei Claude ist das Guthaben oder das Ausgabenlimit erreicht. ${ADMIN}`,
  tidy_model_unknown: `Das eingestellte Modell gibt es bei Claude nicht. ${ADMIN}`,
  tidy_not_accepted: `Claude hat die Anfrage nicht angenommen. ${ADMIN}`,
  tidy_unavailable: 'Claude ist gerade überlastet oder nicht erreichbar. Versuch es in ein paar Minuten noch einmal.',
  tidy_slow: 'Claude hat zu lange gebraucht. Versuch es noch einmal.',
  tidy_cut_off: 'Die Verbindung zu Claude ist abgebrochen. Versuch es noch einmal.',
  tidy_refused: 'Claude wollte diesen Text nicht bearbeiten. Schreib das Rezept im Editor weiter.',
  tidy_incomplete: 'Der Text war zu lang, Claude ist nicht fertig geworden.',
  tidy_unusable: 'Die Antwort von Claude war nicht zu gebrauchen. Versuch es noch einmal.',
  tidy_unsafe: 'Der Vorschlag von Claude hätte Mengen, Fotos oder Schritte verändert, deshalb haben wir ihn verworfen. Versuch es noch einmal.',
  tidy_no_recipe: 'In diesem Text hat Claude kein Rezept gefunden.',
  interrupted: 'Das wurde mehrmals unterbrochen. Versuch es noch einmal.',
};

const PHOTOS = 'Deine Fotos sind noch da.';

/** What sounds different for photos of a recipe. */
const READING: Record<Code, string> = {
  recording_gone: 'Die Fotos gibt es nicht mehr, weil Mundwerk auf einen früheren Stand zurückgesetzt wurde. Verwirf den Entwurf und fotografier das Rezept noch einmal.',
  tidy_month_limit: `Für diesen Monat ist das Geld für Claude aufgebraucht. ${PHOTOS} ${ADMIN}`,
  tidy_day_limit: `Für heute hast du Claude oft genug gebraucht. ${PHOTOS} Morgen geht es wieder.`,
  tidy_key_missing: `Das Lesen von Fotos ist auf dem Server nicht eingerichtet. ${PHOTOS} ${ADMIN}`,
  tidy_unavailable: `Claude ist gerade überlastet oder nicht erreichbar. ${PHOTOS} Versuch es in ein paar Minuten noch einmal.`,
  tidy_cut_off: `Die Verbindung zu Claude ist abgebrochen. ${PHOTOS} Versuch es noch einmal.`,
  tidy_slow: `Claude hat zu lange gebraucht. ${PHOTOS} Versuch es noch einmal.`,
  tidy_refused: 'Claude wollte diese Fotos nicht lesen. Verwirf den Entwurf und schreib das Rezept selbst auf.',
  tidy_incomplete: 'Auf den Fotos steht zu viel auf einmal, Claude ist nicht fertig geworden. Verwirf den Entwurf und nimm weniger Fotos.',
  tidy_no_recipe: 'Auf den Fotos war kein Rezept zu erkennen. Verwirf den Entwurf und mach neue Fotos, gerade von oben und mit gutem Licht.',
};

/** What sounds different for a picture. */
const PAINTING: Record<Code, string> = {
  tidy_month_limit: `Für diesen Monat ist das Geld für Claude aufgebraucht. ${ADMIN}`,
  tidy_day_limit: 'Für heute hast du Claude oft genug gebraucht. Morgen geht es wieder.',
  tidy_key_missing: `Das Malen ist auf dem Server nicht eingerichtet. ${ADMIN}`,
  tidy_refused: 'Claude wollte dieses Gericht nicht malen.',
  tidy_incomplete: 'Claude ist mit dem Bild nicht fertig geworden. Versuch es noch einmal.',
  picture_unusable: 'Mit der Antwort von Claude ließ sich kein Bild malen. Versuch es noch einmal.',
  picture_no_blocks: 'Für dieses Gericht fehlen uns die passenden Formen.',
};

const UNKNOWN = 'Da ist etwas schiefgegangen. Versuch es noch einmal.';

/** Errors only an admin can do something about. */
const FOR_ADMINS: Record<Code, string> = {
  tidy_key_invalid: 'Anthropic nimmt den Schlüssel nicht an. Prüf ANTHROPIC_API_KEY in der Datei .env auf dem Server.',
  tidy_billing: 'Bei Anthropic ist das Guthaben oder das Ausgabenlimit erreicht. Sieh in der Claude Console nach.',
  tidy_model_unknown: 'Anthropic kennt das eingestellte Modell nicht. Prüf ANTHROPIC_MODEL in der Datei .env auf dem Server.',
  tidy_not_accepted: 'Anthropic hat die letzte Anfrage abgelehnt. Das passiert auch, wenn das eigene Ausgabenlimit in der Claude Console erreicht ist.',
};

export const describeFailure = (code: Code | null, kind: DraftKind = 'recording'): string =>
  (kind === 'photos' && READING[code ?? '']) || (LISTENING[code ?? ''] ?? TIDYING[code ?? ''] ?? UNKNOWN);
/** For the picture of a recipe. `forAdmins` explains why nothing is painted at the moment. */
export function describePainting(code: Code | null, forAdmins = false): string {
  if (forAdmins && code === 'tidy_month_limit') return 'Drei Viertel des Geldes für diesen Monat sind verbraucht. Der Rest bleibt für Aufnahmen und Aufräumen. Im nächsten Monat geht es weiter.';
  return (forAdmins && FOR_ADMINS[code ?? '']) || (PAINTING[code ?? ''] ?? TIDYING[code ?? ''] ?? UNKNOWN);
}
export const describeForAdmins = (code: Code | null): string | null => FOR_ADMINS[code ?? ''] ?? null;
