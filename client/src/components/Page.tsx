import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { BackIcon } from './icons.tsx';

interface PageProps {
  title: string;
  /** An installed app on the iPhone has no back button of its own. */
  back?: { to: string; label: string };
  children: ReactNode;
}

export function Page({ title, back, children }: PageProps) {
  return (
    <section className="mx-auto max-w-2xl px-seite pt-[max(26px,env(safe-area-inset-top))] pb-7">
      <title>{`${title} · Mundwerk`}</title>
      {back && (
        <Link to={back.to} className="-mt-3 mb-1 -ml-1.5 inline-flex min-h-11 items-center gap-1 pr-3 font-bold text-oliv">
          <BackIcon size={22} />
          {back.label}
        </Link>
      )}
      <h1 className="mb-4 text-[28px] leading-tight wrap-anywhere">{title}</h1>
      {children}
    </section>
  );
}
