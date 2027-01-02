import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ForwardIcon } from './icons.tsx';
import { NewsDot } from './NewsDot.tsx';

interface LinkCardProps {
  to: string;
  title: string;
  /** Something here has not been read yet. */
  hasNews?: boolean;
  children?: ReactNode;
}

export function LinkCard({ to, title, hasNews = false, children }: LinkCardProps) {
  return (
    <Link to={to} className="flex min-h-16 items-center gap-3 rounded-karte bg-creme px-4.5 py-3 shadow-karte">
      <span className="min-w-0 flex-1">
        <span className="block font-serif text-lg leading-tight wrap-anywhere">
          {title}
          {hasNews && <span className="sr-only">(noch nicht gelesen)</span>}
        </span>
        {children && <span className="mt-1 block text-[15px] text-braun-leise">{children}</span>}
      </span>
      {hasNews && <NewsDot className="flex-none" />}
      <span className="flex-none text-braun-leise">
        <ForwardIcon size={20} />
      </span>
    </Link>
  );
}
