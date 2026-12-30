import { EmptyState } from '../components/EmptyState.tsx';

interface PlaceholderPageProps {
  title: string;
  message: string;
  text: string;
}

export function PlaceholderPage({ title, message, text }: PlaceholderPageProps) {
  return (
    <section className="mx-auto max-w-2xl px-seite pt-[max(26px,env(safe-area-inset-top))] pb-7">
      <title>{`${title} · Mundwerk`}</title>
      <h1 className="mb-4 text-[28px] leading-tight">{title}</h1>
      <EmptyState title={message}>{text}</EmptyState>
    </section>
  );
}
