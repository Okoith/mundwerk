import type { ReactNode } from 'react';
import type { Question } from '../../../shared/draft.ts';

interface QuestionsProps {
  questions: Question[];
  title: string;
  portions: number;
  /** Read from a photo, nobody said anything. */
  isWritten?: boolean;
  /** Answered or skipped, either way it does not come back. */
  onDone(question: Question): void;
  /** Leads to the field, for example "title" or the first empty amount. */
  onShow(question: Question): void;
  /** What was heard was right after all. */
  onHeard(question: Extract<Question, { kind: 'misheard' }>): void;
}

const listing = new Intl.ListFormat('de', { type: 'conjunction' });

/** What Claude could not know. All of it can stay unanswered. */
export function Questions({ questions, title, portions, isWritten = false, onDone, onShow, onHeard }: QuestionsProps) {
  if (questions.length === 0) return null;
  return (
    <section aria-label="Rückfragen" className="flex flex-col gap-3">
      {questions.map((question) => {
        const done = () => onDone(question);
        const show = () => {
          onDone(question);
          onShow(question);
        };
        switch (question.kind) {
          case 'title':
            return (
              <Card key="title" text={`${isWritten ? 'Auf dem Foto steht nicht, wie das Gericht heißt.' : 'Du hast nicht gesagt, wie das Gericht heißt.'} Passt „${title}“?`}>
                <Yes onClick={done}>Passt so</Yes>
                <No onClick={show}>Ändern</No>
              </Card>
            );
          case 'portions':
            return (
              <Card key="portions" text={`Für wie viele Portionen ist das? Ich habe ${portions} eingetragen.`}>
                <Yes onClick={done}>Passt so</Yes>
                <No onClick={show}>Ändern</No>
              </Card>
            );
          case 'amounts':
            return (
              <Card key="amounts" text={`Wie viel brauchst du davon: ${listing.format(question.names)}? Willst du die Mengen ergänzen?`}>
                <Yes onClick={show}>Ja, ergänzen</Yes>
                <No onClick={done}>Nein</No>
              </Card>
            );
          case 'misheard':
            return (
              <Card key={`misheard ${question.understood}`} text={`Meintest du „${question.understood}“? Verstanden habe ich „${question.heard}“.`}>
                <Yes onClick={done}>Ja</Yes>
                <No onClick={() => onHeard(question)}>Nein, „{question.heard}“</No>
              </Card>
            );
          case 'open':
            return (
              <Card key={`open ${question.text}`} text={question.text}>
                <Yes onClick={done}>Erledigt</Yes>
              </Card>
            );
        }
      })}
    </section>
  );
}

function Card({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={text} className="rounded-[20px] bg-kuerbis-hell p-4 text-espresso">
      <p className="mb-3 font-bold wrap-anywhere">{text}</p>
      <div className="flex flex-wrap gap-2.5">{children}</div>
    </div>
  );
}

const Yes = ({ onClick, children }: { onClick(): void; children: ReactNode }) => (
  <button type="button" onClick={onClick} className="min-h-11 cursor-pointer rounded-knopf bg-oliv px-5 font-extrabold text-creme">
    {children}
  </button>
);

const No = ({ onClick, children }: { onClick(): void; children: ReactNode }) => (
  <button type="button" onClick={onClick} className="min-h-11 cursor-pointer rounded-knopf border-[1.5px] border-espresso px-5 font-extrabold wrap-anywhere">
    {children}
  </button>
);
